const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { copyObject, deleteObject, headObject } = require("./fileStorage");
const generateObjectId = require("../utils/generateObjectId");
const { isEmailConfigured, sendFitnessSphereEmail } = require("./emailService");

const TRIAL_DAYS = 7;
const INVITATION_HOURS = 48;
const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "platform", "platform-admin", "mail", "ftp", "support", "help", "billing", "status"]);
const tokenHash = (token) => crypto.createHash("sha256").update(token).digest("hex");

const slugBase = (name) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/g, "") || "gym";

const slugAvailable = async (tx, slug, baseDomain) => {
  if (RESERVED_SLUGS.has(slug)) return false;
  const [gym, domain] = await Promise.all([
    tx.gym.findUnique({ where: { slug }, select: { id: true } }),
    tx.gymDomain.findUnique({ where: { hostname: `${slug}.${baseDomain}` }, select: { id: true } }),
  ]);
  return !gym && !domain;
};

const generateUniqueSlug = async (tx, name, baseDomain) => {
  const base = slugBase(name);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const suffix = attempt === 0 ? "" : `-${attempt + 1}`;
    const candidate = `${base.slice(0, 63 - suffix.length)}${suffix}`;
    if (await slugAvailable(tx, candidate, baseDomain)) return candidate;
  }
  throw new Error("Unable to reserve a unique gym subdomain. Retry provisioning.");
};

const getInviteUrl = (token, slug) => {
  const baseDomain = (process.env.BASE_DOMAIN || "bmw-gym.com").toLowerCase().replace(/^\.+|\.+$/g, "");
  const origin = process.env.CLIENT_URL || "http://localhost:5173";
  const url = process.env.NODE_ENV === "production" ? `https://${slug}.${baseDomain}/accept-invitation` : `${origin}/accept-invitation`;
  return `${url}?token=${encodeURIComponent(token)}`;
};

const smtpConfigured = isEmailConfigured;

const deliverInvitation = async ({ email, ownerName, gymName, inviteUrl }) => {
  if (!smtpConfigured()) return {
    delivered: false,
    developmentUrl: process.env.NODE_ENV === "production" ? undefined : inviteUrl,
    missingConfiguration: true,
  };
  await sendFitnessSphereEmail({
    to: email,
    subject: `Fitness Sphere - Set up your ${gymName} owner account`,
    heading: `Welcome, ${ownerName}`,
    paragraphs: [`Your ${gymName} gym workspace is ready on Fitness Sphere.`, `Use this single-use invitation link within ${INVITATION_HOURS} hours to set your owner password.`],
    actionUrl: inviteUrl,
    actionLabel: "Activate gym owner account",
    portal: "GYM OWNER INVITATION",
  });
  return { delivered: true };
};

const buildWebsiteSettings = (application) => {
  const submitted = application.websiteDetails && typeof application.websiteDetails === "object" ? application.websiteDetails : {};
  return {
    primaryColor: submitted.brandColors?.primary || "#e2b95f",
    secondaryColor: submitted.brandColors?.secondary || "#151719",
    description: application.description || "",
    facilities: submitted.facilities || [],
    trainers: submitted.trainers || [],
    openingHours: submitted.openingHours || "",
    socialLinks: submitted.socialLinks || {},
    membershipPlans: submitted.membershipPlans || [],
    media: submitted.media || {},
  };
};

const getProvisioningDetails = async (applicationId) => prisma.gymApplication.findUnique({
  where: { id: applicationId },
  select: {
    id: true, gymName: true, legalName: true, description: true, email: true, phone: true,
    ownerName: true, ownerEmail: true, ownerPhone: true, address: true, websiteDetails: true,
    status: true, internalNotes: true, reviewMessage: true, reviewedBy: true, reviewedAt: true,
    provisioningStatus: true, provisioningError: true, provisioningStartedAt: true, provisionedAt: true,
    provisionedBy: true, mediaTransferStatus: true, mediaTransferError: true, createdAt: true,
    gym: { select: {
      id: true, gymName: true, slug: true, email: true, phone: true, address: true, logo: true, websiteSettings: true,
        users: { where: { role: "GYM_OWNER" }, select: { id: true, name: true, email: true, status: true }, take: 1 },
        domains: { where: { isPrimary: true }, select: { hostname: true, status: true, verifiedAt: true, activatedAt: true }, take: 1 },
        invitations: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, email: true, status: true, expiresAt: true, acceptedAt: true } },
        saasSubscription: { select: { status: true, trialStartAt: true, trialEndAt: true, plan: { select: { code: true, name: true } } } },
    } },
  },
});

const getApplicationMediaSources = (application) => {
  const media = application.websiteDetails?.media || {};
  const assets = [];
  if (media.logoKey) assets.push({ kind: "logo", sourceKey: media.logoKey, metadata: { id: "application-logo", alt: media.logoAlt || "" } });
  if (media.coverKey) assets.push({ kind: "cover", sourceKey: media.coverKey, metadata: { id: "application-cover", alt: media.coverAlt || "" } });
  for (const [index, asset] of (Array.isArray(media.gallery) ? media.gallery : []).entries()) {
    if (asset?.key) assets.push({ kind: "gallery", sourceKey: asset.key, metadata: { id: asset.id || `application-gallery-${index}`, alt: asset.alt || "" } });
  }
  return assets;
};

const tenantMediaTargetKey = (applicationId, gymId, kind, sourceKey) => {
  const prefix = `applications/${applicationId}/${kind}/`;
  if (typeof sourceKey !== "string" || !sourceKey.startsWith(prefix) || sourceKey.includes("..")) throw new Error("Application media key is outside its private application folder.");
  const filename = sourceKey.slice(prefix.length);
  if (!/^[a-f0-9-]{36}\.(?:jpg|png|webp)$/i.test(filename)) throw new Error("Application media key is invalid.");
  const folder = kind === "logo" ? "branding/logo" : kind === "cover" ? "branding/cover" : "gallery";
  return `gyms/${gymId}/${folder}/${applicationId}-${filename}`;
};

const transferApplicationMedia = async (applicationId, gymId) => {
  const application = await prisma.gymApplication.findUnique({ where: { id: applicationId }, select: { websiteDetails: true, mediaTransferStatus: true } });
  if (!application) throw new Error("Gym application is no longer available.");
  if (application.mediaTransferStatus === "complete" || application.mediaTransferStatus === "not_required") return { status: application.mediaTransferStatus };
  const sources = getApplicationMediaSources(application);
  if (!sources.length) {
    await prisma.gymApplication.update({ where: { id: applicationId }, data: { mediaTransferStatus: "not_required", mediaTransferError: null } });
    return { status: "not_required" };
  }
  try {
    const transferred = [];
    for (const asset of sources) {
      const key = tenantMediaTargetKey(applicationId, gymId, asset.kind, asset.sourceKey);
      const metadata = await headObject(asset.sourceKey);
      await copyObject({ sourceKey: asset.sourceKey, destinationKey: key, contentType: metadata.ContentType });
      transferred.push({ ...asset, key, contentType: metadata.ContentType || "image/jpeg", size: metadata.ContentLength || null, uploadedAt: new Date().toISOString() });
    }
    const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { logo: true, websiteSettings: true } });
    if (!gym) throw new Error("Provisioned gym is no longer available.");
    const current = gym.websiteSettings && typeof gym.websiteSettings === "object" ? gym.websiteSettings : {};
    const media = current.media && typeof current.media === "object" ? { ...current.media } : {};
    const logo = transferred.find((asset) => asset.kind === "logo");
    const cover = transferred.find((asset) => asset.kind === "cover");
    media.cover = cover ? { id: cover.metadata.id, key: cover.key, alt: cover.metadata.alt, contentType: cover.contentType, size: cover.size, uploadedAt: cover.uploadedAt } : null;
    media.gallery = transferred.filter((asset) => asset.kind === "gallery").map((asset) => ({ id: asset.metadata.id, key: asset.key, alt: asset.metadata.alt, contentType: asset.contentType, size: asset.size, uploadedAt: asset.uploadedAt }));
    await prisma.$transaction([
      prisma.gym.update({ where: { id: gymId }, data: { ...(logo ? { logo: logo.key } : {}), websiteSettings: { ...current, media } } }),
      prisma.gymApplication.update({ where: { id: applicationId }, data: { mediaTransferStatus: "complete", mediaTransferError: null } }),
    ]);
    await Promise.all(sources.map((asset) => deleteObject(asset.sourceKey).catch(() => {})));
    return { status: "complete" };
  } catch (error) {
    const message = String(error.message || "Media transfer failed.").slice(0, 1000);
    await prisma.gymApplication.update({ where: { id: applicationId }, data: { mediaTransferStatus: "failed", mediaTransferError: message } }).catch(() => {});
    return { status: "failed", error: message };
  }
};

/**
 * Register a gym from the platform control center.
 *
 * This intentionally creates an approved GymApplication and then delegates to
 * the existing provisioning path. That keeps slug reservation, trial setup,
 * invitation delivery, media defaults, and audit behavior identical to the
 * reviewed public-application flow.
 */
const registerGymOwner = async ({ applicationData, planCode, platformAdminId }) => {
  let registration;
  try {
    registration = await prisma.$transaction(async (tx) => {
      const plan = await tx.saasPlan.findUnique({ where: { code: planCode }, select: { id: true, isActive: true } });
      if (!plan || !plan.isActive) {
        throw Object.assign(new Error(`The ${planCode} SaaS plan is not configured or active.`), { status: 409, code: "SAAS_PLAN_UNAVAILABLE" });
      }

      const duplicateApplication = await tx.gymApplication.findFirst({
        where: { ownerEmail: applicationData.ownerEmail, status: { in: ["submitted", "under_review", "changes_requested", "approved"] } },
        select: { id: true, status: true, provisioningStatus: true },
      });
      if (duplicateApplication) {
        if (duplicateApplication.status === "approved" && ["failed", "not_started"].includes(duplicateApplication.provisioningStatus)) {
          return { application: duplicateApplication };
        }
        throw Object.assign(new Error("An application for this owner email already exists. Review or provision it from Gym Applications."), { status: 409, code: "APPLICATION_ALREADY_EXISTS" });
      }

      const existingOwner = await tx.user.findFirst({
        where: { email: applicationData.ownerEmail, role: "GYM_OWNER", status: { in: ["active", "inactive"] } },
        select: { id: true, gymId: true },
      });
      if (existingOwner) {
        throw Object.assign(new Error("A gym owner account with this email already exists."), { status: 409, code: "OWNER_EMAIL_ALREADY_EXISTS" });
      }

      const created = await tx.gymApplication.create({
        data: {
          id: generateObjectId(),
          ...applicationData,
          status: "approved",
          reviewedBy: platformAdminId,
          reviewedAt: new Date(),
          internalNotes: "Registered directly by a platform administrator.",
        },
        select: { id: true, gymName: true, status: true, createdAt: true },
      });
      await tx.platformAuditLog.create({
        data: {
          id: generateObjectId(),
          platformAdminId,
          action: "gymApplication.direct_registration",
          entityType: "gymApplication",
          entityId: created.id,
          metadata: { gymName: applicationData.gymName, ownerEmail: applicationData.ownerEmail, planCode },
        },
      });
      return { application: created };
    }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 20000 });
  } catch (error) {
    if (error.code === "P2034") {
      throw Object.assign(new Error("Another registration is using this owner email. Retry after checking Gym Applications."), { status: 409, code: "APPLICATION_SUBMISSION_CONFLICT" });
    }
    throw error;
  }

  return provisionApprovedApplication({ applicationId: registration.application.id, planCode, platformAdminId });
};

const provisionApprovedApplication = async ({ applicationId, planCode = "starter", platformAdminId }) => {
  const invitationToken = crypto.randomBytes(32).toString("base64url");
  const passwordHash = await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 12);
  const now = new Date();
  const baseDomain = (process.env.BASE_DOMAIN || "bmw-gym.com").toLowerCase().replace(/^\.+|\.+$/g, "");
  try {
    if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(baseDomain)) {
      throw new Error("BASE_DOMAIN must be configured as a valid platform domain before provisioning.");
    }
    const result = await prisma.$transaction(async (tx) => {
      const application = await tx.gymApplication.findUnique({ where: { id: applicationId }, include: { gym: true } });
      if (!application) throw Object.assign(new Error("Gym application not found."), { status: 404, code: "APPLICATION_NOT_FOUND" });
      if (application.provisioningStatus === "provisioned" && application.gym) {
        return { alreadyProvisioned: true, application, gymId: application.gym.id, invitationId: null, slug: application.gym.slug, mediaTransferStatus: application.mediaTransferStatus };
      }
      if (application.status !== "approved") throw Object.assign(new Error("Only approved applications can be provisioned."), { status: 409, code: "APPLICATION_NOT_APPROVED" });

      const plan = await tx.saasPlan.findUnique({ where: { code: planCode } });
      if (!plan || !plan.isActive) throw Object.assign(new Error(`The ${planCode} SaaS plan is not configured or active.`), { status: 409, code: "SAAS_PLAN_UNAVAILABLE" });
      const slug = await generateUniqueSlug(tx, application.gymName, baseDomain);
      const gymId = generateObjectId();
      const domainHost = `${slug}.${baseDomain}`;
      const trialEndAt = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
      const gym = await tx.gym.create({
        data: {
          id: gymId,
          gymName: application.gymName,
          slug,
          email: application.email,
          phone: application.phone,
          address: application.address,
          websiteSettings: buildWebsiteSettings(application),
          createdBy: platformAdminId,
          applicationId: application.id,
          status: "active",
        },
      });
      const user = await tx.user.create({
        data: {
          id: generateObjectId(), gymId, name: application.ownerName,
          email: application.ownerEmail, phone: application.ownerPhone,
          passwordHash, role: "GYM_OWNER", status: "inactive", permissions: [],
        },
        select: { id: true, email: true },
      });
      await tx.saasSubscription.create({
        data: {
          id: generateObjectId(), gymId, planId: plan.id, billingCycle: "monthly", status: "trialing",
          trialStartAt: now, trialEndAt, currentPeriodStart: now, currentPeriodEnd: trialEndAt,
          nextBillingAt: trialEndAt,
          gracePeriodEndAt: new Date(trialEndAt.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      await tx.gymDomain.create({ data: { id: generateObjectId(), gymId, hostname: domainHost, isPrimary: true, status: "reserved" } });
      const invitation = await tx.ownerInvitation.create({
        data: {
          id: generateObjectId(), gymId, userId: user.id, email: user.email,
          tokenHash: tokenHash(invitationToken), status: "pending",
          expiresAt: new Date(now.getTime() + INVITATION_HOURS * 60 * 60 * 1000),
        },
      });
      const mediaSources = getApplicationMediaSources(application);
      await tx.gymApplication.update({
        where: { id: application.id },
        data: {
          provisioningStatus: "provisioned", provisioningError: null, provisioningStartedAt: now,
          provisionedAt: now, provisionedBy: platformAdminId,
          mediaTransferStatus: mediaSources.length ? "pending" : "not_required", mediaTransferError: null,
        },
      });
      await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId, action: "gymApplication.provisioned",
        entityType: "gymApplication", entityId: application.id,
        metadata: { gymId: gym.id, slug, ownerEmail: application.ownerEmail },
      } });
      return { alreadyProvisioned: false, application, gymId: gym.id, invitationId: invitation.id, slug, mediaTransferStatus: mediaSources.length ? "pending" : "not_required" };
    }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 20000 });

    let mediaTransfer = { status: "not_required" };
    if (result.mediaTransferStatus === "pending" || result.mediaTransferStatus === "failed") {
      mediaTransfer = await transferApplicationMedia(applicationId, result.gymId);
    }
    let details = await getProvisioningDetails(applicationId);
    if (result.alreadyProvisioned) return {
      application: details, invitationDelivery: "unchanged", invitationUrl: undefined, alreadyProvisioned: true,
      deliveryError: mediaTransfer.error ? "Gym media transfer did not finish. Retry provisioning to finish media setup." : undefined,
    };
    const invitationUrl = getInviteUrl(invitationToken, result.slug);
    try {
      const delivery = await deliverInvitation({ email: details.gym.users[0].email, ownerName: details.gym.users[0].name, gymName: details.gym.gymName, inviteUrl: invitationUrl });
      await prisma.ownerInvitation.update({ where: { id: result.invitationId }, data: { status: delivery.delivered ? "sent" : "pending", sentAt: delivery.delivered ? new Date() : null } });
      const invitationDelivery = delivery.delivered ? "sent" : delivery.developmentUrl ? "development_link" : "unconfigured";
      return {
        application: await getProvisioningDetails(applicationId),
        invitationDelivery,
        invitationUrl: delivery.developmentUrl,
        deliveryError: [delivery.missingConfiguration && !delivery.developmentUrl ? "SMTP is not configured; the owner invitation remains pending." : null, mediaTransfer.error ? "Gym media transfer did not finish. Retry provisioning to finish media setup." : null].filter(Boolean).join(" ") || undefined,
        alreadyProvisioned: false,
      };
    } catch (deliveryError) {
      await prisma.ownerInvitation.update({ where: { id: result.invitationId }, data: { status: "delivery_failed" } });
      return { application: await getProvisioningDetails(applicationId), invitationDelivery: "failed", invitationUrl: undefined, deliveryError: "Owner invitation could not be delivered; use the resend action after checking email configuration.", alreadyProvisioned: false };
    }
  } catch (error) {
    await prisma.gymApplication.updateMany({
      where: { id: applicationId, provisioningStatus: { not: "provisioned" } },
      data: { provisioningStatus: "failed", provisioningError: String(error.message || "Provisioning failed.").slice(0, 1000), provisioningStartedAt: now },
    }).catch(() => {});
    if (error.code === "P2002" || error.code === "P2034") {
      const latest = await getProvisioningDetails(applicationId).catch(() => null);
      if (latest?.provisioningStatus === "provisioned") return { application: latest, invitationDelivery: "unchanged", alreadyProvisioned: true };
      if (error.code === "P2034") throw Object.assign(new Error("Provisioning is already running. Retry shortly."), { status: 409, code: "PROVISIONING_CONFLICT" });
    }
    throw error;
  }
};

const issueOwnerInvitation = async (applicationId, platformAdminId) => {
  const details = await getProvisioningDetails(applicationId);
  if (!details?.gym) throw Object.assign(new Error("Provisioned gym not found."), { status: 404, code: "GYM_NOT_PROVISIONED" });
  const user = details.gym.users[0];
  if (!user || user.status === "active") throw Object.assign(new Error("No pending owner account is available for invitation."), { status: 409, code: "OWNER_NOT_PENDING" });
  const invitationToken = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_HOURS * 60 * 60 * 1000);
  const invitation = await prisma.ownerInvitation.upsert({
    where: { gymId_email: { gymId: details.gym.id, email: user.email } },
    create: { id: generateObjectId(), gymId: details.gym.id, userId: user.id, email: user.email, tokenHash: tokenHash(invitationToken), status: "pending", expiresAt },
    update: { tokenHash: tokenHash(invitationToken), status: "pending", expiresAt, acceptedAt: null, sentAt: null },
  });
  const invitationUrl = getInviteUrl(invitationToken, details.gym.slug);
  try {
    const delivery = await deliverInvitation({ email: user.email, ownerName: details.gym.users[0].name, gymName: details.gym.gymName, inviteUrl: invitationUrl });
    await prisma.ownerInvitation.update({ where: { id: invitation.id }, data: { status: delivery.delivered ? "sent" : "pending", sentAt: delivery.delivered ? new Date() : null } });
    if (platformAdminId) await prisma.platformAuditLog.create({ data: {
      id: generateObjectId(), platformAdminId, action: "ownerInvitation.resent", entityType: "ownerInvitation", entityId: invitation.id,
      metadata: { gymId: details.gym.id, email: user.email, delivery: delivery.delivered ? "sent" : "pending" },
    } });
    return {
      delivery: delivery.delivered ? "sent" : delivery.developmentUrl ? "development_link" : "unconfigured",
      invitationUrl: delivery.developmentUrl,
      deliveryError: delivery.missingConfiguration && !delivery.developmentUrl ? "SMTP is not configured; the owner invitation remains pending." : undefined,
    };
  } catch {
    await prisma.ownerInvitation.update({ where: { id: invitation.id }, data: { status: "delivery_failed" } });
    throw Object.assign(new Error("Invitation could not be delivered. Check SMTP configuration and retry."), { status: 502, code: "INVITATION_DELIVERY_FAILED" });
  }
};

const acceptOwnerInvitation = async ({ token, password }) => {
  const hash = tokenHash(token);
  const invitation = await prisma.ownerInvitation.findUnique({
    where: { tokenHash: hash },
    select: { id: true, gymId: true, userId: true, tokenHash: true, status: true, expiresAt: true },
  });
  if (!invitation) throw Object.assign(new Error("Invitation is invalid or has already been used."), { status: 400, code: "INVITATION_INVALID" });
  if (invitation.status === "accepted") throw Object.assign(new Error("Invitation has already been used."), { status: 409, code: "INVITATION_USED" });
  if (invitation.expiresAt <= new Date()) {
    await prisma.ownerInvitation.updateMany({ where: { id: invitation.id, status: { in: ["pending", "sent"] } }, data: { status: "expired" } });
    throw Object.assign(new Error("Invitation has expired. Ask the platform administrator to resend it."), { status: 410, code: "INVITATION_EXPIRED" });
  }
  if (invitation.status !== "pending" && invitation.status !== "sent") throw Object.assign(new Error("Invitation is no longer available."), { status: 409, code: "INVITATION_UNAVAILABLE" });
  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.ownerInvitation.updateMany({ where: { id: invitation.id, tokenHash: hash, status: { in: ["pending", "sent"] }, expiresAt: { gt: now } }, data: { status: "accepted", acceptedAt: now } });
    if (claimed.count !== 1) throw Object.assign(new Error("Invitation is invalid, expired, or has already been used."), { status: 409, code: "INVITATION_USED" });
    await tx.user.update({ where: { gymId_id: { gymId: invitation.gymId, id: invitation.userId } }, data: { passwordHash, status: "active" }, select: { id: true } });
  });
  return { gymId: invitation.gymId, gymSlug: (await prisma.gym.findUnique({ where: { id: invitation.gymId }, select: { slug: true } }))?.slug };
};

const inspectOwnerInvitation = async (token) => {
  const invitation = await prisma.ownerInvitation.findUnique({ where: { tokenHash: tokenHash(token) }, include: { gym: { select: { gymName: true } }, user: { select: { email: true, name: true, role: true, status: true } } } });
  if (!invitation || !["pending", "sent"].includes(invitation.status) || invitation.expiresAt <= new Date() || invitation.user.role !== "GYM_OWNER" || invitation.user.status !== "inactive") {
    throw Object.assign(new Error("Invitation is invalid or expired. Ask the platform administrator to resend it."), { status: 400, code: "INVITATION_INVALID" });
  }
  return { gymName: invitation.gym.gymName, ownerEmail: invitation.user.email, ownerName: invitation.user.name };
};

module.exports = { acceptOwnerInvitation, inspectOwnerInvitation, generateUniqueSlug, issueOwnerInvitation, provisionApprovedApplication, registerGymOwner, slugBase, tokenHash };
