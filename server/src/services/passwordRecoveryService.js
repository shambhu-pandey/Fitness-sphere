const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const emailService = require("./emailService");

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const hashValue = (value) => crypto.createHash("sha256").update(value).digest("hex");
const invalidCodeError = () => Object.assign(new Error("The verification code is invalid or expired. Request a new code."), { status: 400, code: "OTP_INVALID" });
const reportMailFailure = (error) => {
  const code = /^[A-Z0-9_-]{1,40}$/i.test(error?.code || "") ? error.code : "delivery_failed";
  console.error(`[MAIL] Password recovery email ${code}.`);
};

const getAccount = async ({ email, portal, gymId }) => portal === "platform"
  ? prisma.platformAdmin.findUnique({ where: { email }, select: { id: true, email: true, isActive: true } })
  : prisma.user.findUnique({ where: { gymId_email: { gymId, email } }, select: { id: true, gymId: true, email: true, role: true, status: true } });

const getEligibility = (account, portal) => Boolean(account && (portal === "platform"
  ? account.isActive
  : account.role === "GYM_OWNER" && account.status === "active"));

const getOwnerFilter = (account, portal) => portal === "platform"
  ? { platformAdminId: account.id }
  : { userId: account.id };

const lockAccount = (tx, account, portal) => portal === "platform"
  ? tx.$queryRaw`SELECT "id" FROM "PlatformAdmin" WHERE "id" = ${account.id} FOR UPDATE`
  : tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${account.id} AND "gymId" = ${account.gymId} FOR UPDATE`;

const requestOtp = async ({ email, portal, gymId }) => {
  const emailDeliveryConfigured = emailService.isEmailConfigured();
  if (!emailDeliveryConfigured) return { emailDeliveryConfigured: false };

  const account = await getAccount({ email, portal, gymId });
  if (!getEligibility(account, portal)) return { emailDeliveryConfigured: true, emailAccepted: false };

  const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const otpHash = await bcrypt.hash(otp, 12);
  const now = new Date();
  const ownerFilter = getOwnerFilter(account, portal);
  const record = await prisma.$transaction(async (tx) => {
    await lockAccount(tx, account, portal);
    const recent = await tx.passwordResetToken.findFirst({
      where: { ...ownerFilter, otpHash: { not: null }, createdAt: { gt: new Date(now.getTime() - OTP_RESEND_MS) } },
      select: { id: true },
    });
    if (recent) return { coolingDown: true };

    await tx.passwordResetToken.deleteMany({ where: ownerFilter });
    const created = await tx.passwordResetToken.create({
      data: {
        id: generateObjectId(),
        tokenHash: hashValue(crypto.randomBytes(32).toString("base64url")),
        otpHash,
        attempts: 0,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        ...ownerFilter,
      },
      select: { id: true },
    });
    return { id: created.id };
  });
  if (record.coolingDown) return { emailDeliveryConfigured: true, coolingDown: true };

  const isPlatform = portal === "platform";
  try {
    const delivery = await emailService.sendFitnessSphereEmail({
      to: account.email,
      subject: isPlatform ? "Your Fitness Sphere Admin verification code" : "Your Fitness Sphere verification code",
      heading: "Verify your email to reset your password",
      paragraphs: [`Your six-digit password reset code is ${otp}.`, "This code expires in five minutes and can be used once. If you did not request this code, ignore this message."],
      portal: isPlatform ? "ADMIN PORTAL SECURITY" : "GYM OWNER PORTAL SECURITY",
    });
    if (!Array.isArray(delivery?.accepted) || delivery.accepted.length === 0) {
      throw Object.assign(new Error("The email provider did not accept the message."), { code: "EMAIL_NOT_ACCEPTED" });
    }
  } catch (error) {
    reportMailFailure(error);
    try {
      await prisma.passwordResetToken.deleteMany({ where: { id: record.id } });
    } catch {
      console.error("[MAIL] Failed OTP record cleanup after email delivery failure.");
    }
    throw Object.assign(new Error("Password recovery email could not be accepted by the provider."), {
      status: 503,
      code: "EMAIL_DELIVERY_UNAVAILABLE",
    });
  }
  return { emailDeliveryConfigured: true, emailAccepted: true };
};

const verifyOtp = async ({ email, otp, portal, gymId }) => {
  const account = await getAccount({ email, portal, gymId });
  if (!getEligibility(account, portal)) throw invalidCodeError();
  const ownerFilter = getOwnerFilter(account, portal);
  const now = new Date();
  const record = await prisma.passwordResetToken.findFirst({
    where: { ...ownerFilter, otpHash: { not: null }, usedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS }, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { id: true, otpHash: true, attempts: true },
  });
  if (!record || !await bcrypt.compare(otp, record.otpHash)) {
    if (record) {
      await prisma.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS }, expiresAt: { gt: now } },
        data: { attempts: { increment: 1 } },
      });
    }
    throw invalidCodeError();
  }

  const verificationToken = crypto.randomBytes(32).toString("base64url");
  const verifiedAt = new Date();
  const claimed = await prisma.passwordResetToken.updateMany({
    where: { id: record.id, usedAt: null, verifiedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS }, expiresAt: { gt: verifiedAt } },
    data: {
      usedAt: verifiedAt,
      verifiedAt,
      verificationTokenHash: hashValue(verificationToken),
      expiresAt: new Date(verifiedAt.getTime() + OTP_TTL_MS),
    },
  });
  if (claimed.count !== 1) throw invalidCodeError();
  return { verificationToken };
};

const resetPasswordWithOtp = async ({ verificationToken, password, portal, gymId }) => {
  const tokenHash = hashValue(verificationToken);
  const now = new Date();
  const reset = await prisma.passwordResetToken.findUnique({
    where: { verificationTokenHash: tokenHash },
    select: {
      id: true, userId: true, platformAdminId: true, usedAt: true, verifiedAt: true,
      verificationTokenHash: true, expiresAt: true,
      user: { select: { id: true, gymId: true, email: true, role: true, status: true } },
      platformAdmin: { select: { id: true, email: true, isActive: true } },
    },
  });
  const grantNotExpired = reset?.verifiedAt && reset.verifiedAt.getTime() + OTP_TTL_MS > now.getTime();
  const valid = reset && reset.usedAt && reset.expiresAt > now && grantNotExpired && (portal === "platform"
    ? reset.platformAdmin?.isActive && !reset.userId
    : reset.user?.role === "GYM_OWNER" && reset.user.status === "active" && reset.user.gymId === gymId && !reset.platformAdminId);
  if (!valid) throw invalidCodeError();

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: reset.id, verificationTokenHash: tokenHash, usedAt: { not: null }, verifiedAt: { not: null }, expiresAt: { gt: new Date() } },
      data: { verificationTokenHash: null, verifiedAt: null },
    });
    if (claimed.count !== 1) throw invalidCodeError();

    if (portal === "platform") {
      const updated = await tx.platformAdmin.updateMany({ where: { id: reset.platformAdminId, isActive: true }, data: { passwordHash, passwordChangedAt: new Date() } });
      if (updated.count !== 1) throw invalidCodeError();
    } else {
      const updated = await tx.user.updateMany({ where: { id: reset.userId, gymId, role: "GYM_OWNER", status: "active" }, data: { passwordHash, passwordChangedAt: new Date() } });
      if (updated.count !== 1) throw invalidCodeError();
    }
    await tx.passwordResetToken.deleteMany({ where: { ...getOwnerFilter(portal === "platform" ? { id: reset.platformAdminId } : { id: reset.userId }, portal), id: { not: reset.id } } });
  });

  try {
    await emailService.sendFitnessSphereEmail({
      to: portal === "platform" ? reset.platformAdmin.email : reset.user.email,
      subject: portal === "platform" ? "Your Fitness Sphere Admin password was changed" : "Your Fitness Sphere password was changed",
      heading: "Your password was changed",
      paragraphs: ["The password for your Fitness Sphere account was just changed.", "If you did not make this change, contact your Fitness Sphere administrator immediately."],
      portal: portal === "platform" ? "ADMIN PORTAL SECURITY" : "GYM OWNER PORTAL SECURITY",
    });
  } catch (error) {
    reportMailFailure(error);
  }
};

module.exports = { requestOtp, verifyOtp, resetPasswordWithOtp, hashValue, OTP_MAX_ATTEMPTS, OTP_RESEND_MS, OTP_TTL_MS };
