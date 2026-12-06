const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const emailService = require("./emailService");
const { prisma } = require("../config/prisma");
const { stubMethod } = require("../tests/runtimeTestUtils");
const { requestOtp, verifyOtp, resetPasswordWithOtp, OTP_MAX_ATTEMPTS, OTP_TTL_MS, OTP_RESEND_MS, hashValue } = require("./passwordRecoveryService");

const ownerId = "a".repeat(24);
const gymId = "b".repeat(24);
const adminId = "c".repeat(24);
const code = "042681";
const owner = { id: ownerId, gymId, email: "owner@example.test", role: "GYM_OWNER", status: "active" };
const admin = { id: adminId, email: "admin@example.test", isActive: true };

const configureMail = (t, sent = []) => {
  const names = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM", "CLIENT_URL"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  Object.assign(process.env, { SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_SECURE: "false", SMTP_USER: "sender@example.test", SMTP_PASSWORD: "smtp-secret", MAIL_FROM: "Fitness Sphere <sender@example.test>", CLIENT_URL: "https://fitness.example" });
  t.after(() => names.forEach((name) => previous[name] === undefined ? delete process.env[name] : process.env[name] = previous[name]));
  stubMethod(t, emailService, "sendFitnessSphereEmail", async (message) => { sent.push(message); return { accepted: [message.to] }; });
  return sent;
};

const setupOtpRequest = (t, { account = owner, sent = [] } = {}) => {
  configureMail(t, sent);
  stubMethod(t, prisma.user, "findUnique", async (args) => {
    assert.deepEqual(args.where, { gymId_email: { gymId, email: account?.email || "owner@example.test" } });
    return account;
  });
  const created = [];
  const deleted = [];
  let recent = null;
  let lockQueryCount = 0;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    $queryRaw: async () => { lockQueryCount += 1; },
    passwordResetToken: {
      findFirst: async (query) => { recent = query; return null; },
      deleteMany: async ({ where }) => { deleted.push(where); return { count: 0 }; },
      create: async ({ data }) => { created.push(data); return { id: data.id }; },
    },
  }));
  return { created, deleted, sent, getRecent: () => recent, getLockQueryCount: () => lockQueryCount };
};

test("owner receives a six-digit OTP by email while only its bcrypt hash is stored", async (t) => {
  const state = setupOtpRequest(t);
  const result = await requestOtp({ email: owner.email, portal: "gym", gymId });
  assert.deepEqual(result, { emailDeliveryConfigured: true, emailAccepted: true });
  assert.equal(state.created.length, 1);
  const stored = state.created[0];
  const emailedCode = state.sent[0].paragraphs[0].match(/\b(\d{6})\b/)[1];
  assert.match(emailedCode, /^\d{6}$/);
  assert.equal(await bcrypt.compare(emailedCode, stored.otpHash), true);
  assert.match(stored.otpHash, /^\$2/);
  assert.notEqual(stored.otpHash, emailedCode);
  assert.equal(stored.attempts, 0);
  assert.equal(stored.userId, ownerId);
  assert.equal(stored.platformAdminId, undefined);
  assert.ok(Math.abs(stored.expiresAt.getTime() - Date.now() - OTP_TTL_MS) < 2000);
  assert.equal(state.sent[0].to, owner.email);
  assert.match(state.sent[0].subject, /verification code/i);
  assert.equal(JSON.stringify(result).includes(emailedCode), false);
  assert.equal(state.getLockQueryCount(), 1);
  assert.deepEqual(state.deleted, [{ userId: ownerId }]);
  assert.ok(state.getRecent().where.createdAt.gt instanceof Date);
});

test("unknown, inactive, and non-owner emails receive the same generic configured response without sending", async (t) => {
  for (const account of [null, { ...owner, status: "inactive" }, { ...owner, role: "GYM_STAFF" }]) {
    const sent = [];
    configureMail(t, sent);
    stubMethod(t, prisma.user, "findUnique", async () => account);
    let transactions = 0;
    stubMethod(t, prisma, "$transaction", async () => { transactions += 1; });
    assert.deepEqual(await requestOtp({ email: owner.email, portal: "gym", gymId }), { emailDeliveryConfigured: true, emailAccepted: false });
    assert.equal(transactions, 0);
    assert.equal(sent.length, 0);
  }
});

test("missing central email configuration is reported before account lookup", async (t) => {
  const previous = process.env.SMTP_PASSWORD;
  delete process.env.SMTP_PASSWORD;
  t.after(() => previous === undefined ? delete process.env.SMTP_PASSWORD : process.env.SMTP_PASSWORD = previous);
  let accountLookups = 0;
  stubMethod(t, prisma.user, "findUnique", async () => { accountLookups += 1; return owner; });
  assert.deepEqual(await requestOtp({ email: owner.email, portal: "gym", gymId }), { emailDeliveryConfigured: false });
  assert.equal(accountLookups, 0);
});

test("resend is blocked for 60 seconds and a later request replaces the previous OTP", async (t) => {
  const sent = [];
  configureMail(t, sent);
  stubMethod(t, prisma.user, "findUnique", async () => owner);
  let creations = 0;
  let deletes = 0;
  let isRecent = true;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    $queryRaw: async () => {},
    passwordResetToken: {
      findFirst: async ({ where }) => {
        assert.ok(where.createdAt.gt instanceof Date);
        return isRecent ? { id: "recent" } : null;
      },
      deleteMany: async () => { deletes += 1; return { count: 1 }; },
      create: async ({ data }) => { creations += 1; return { id: data.id }; },
    },
  }));
  assert.deepEqual(await requestOtp({ email: owner.email, portal: "gym", gymId }), { emailDeliveryConfigured: true, coolingDown: true });
  assert.equal(creations, 0);
  assert.equal(sent.length, 0);
  assert.equal(deletes, 0);
  isRecent = false;
  assert.deepEqual(await requestOtp({ email: owner.email, portal: "gym", gymId }), { emailDeliveryConfigured: true, emailAccepted: true });
  assert.equal(creations, 1);
  assert.equal(deletes, 1);
  assert.equal(sent.length, 1);
  assert.equal(OTP_RESEND_MS, 60_000);
});

test("provider rejection never exposes the OTP or claims delivery", async (t) => {
  const sent = [];
  const state = setupOtpRequest(t, { sent });
  stubMethod(t, emailService, "sendFitnessSphereEmail", async (message) => { sent.push(message); throw Object.assign(new Error("secret provider response"), { code: "EAUTH" }); });
  let cleanup;
  stubMethod(t, prisma.passwordResetToken, "deleteMany", async (args) => { cleanup = args; return { count: 1 }; });
  const logs = [];
  t.mock.method(console, "error", (...args) => logs.push(args));
  await assert.rejects(requestOtp({ email: owner.email, portal: "gym", gymId }), (error) => {
    assert.equal(error.code, "EMAIL_DELIVERY_UNAVAILABLE");
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /\d{6}/);
    return true;
  });
  assert.equal(state.created.length, 1);
  assert.deepEqual(cleanup.where, { id: state.created[0].id });
  assert.doesNotMatch(JSON.stringify(logs), /secret provider response|\d{6}/);
});

test("an SMTP response without an accepted recipient is treated as a delivery failure", async (t) => {
  const state = setupOtpRequest(t);
  stubMethod(t, emailService, "sendFitnessSphereEmail", async () => ({ accepted: [], rejected: [owner.email] }));
  stubMethod(t, prisma.passwordResetToken, "deleteMany", async () => ({ count: 1 }));
  const logs = [];
  t.mock.method(console, "error", (...args) => logs.push(args));
  await assert.rejects(requestOtp({ email: owner.email, portal: "gym", gymId }), { code: "EMAIL_DELIVERY_UNAVAILABLE", status: 503 });
  assert.equal(state.created.length, 1);
  assert.match(JSON.stringify(logs), /EMAIL_NOT_ACCEPTED/);
  assert.doesNotMatch(JSON.stringify(logs), /\d{6}|owner@example\.test/);
});

test("valid owner OTP returns a one-use grant, consumes the OTP and preserves tenant scoping", async (t) => {
  configureMail(t);
  const otpHash = await bcrypt.hash(code, 4);
  let queried;
  let claim;
  stubMethod(t, prisma.user, "findUnique", async (args) => { queried = args; return owner; });
  stubMethod(t, prisma.passwordResetToken, "findFirst", async (args) => {
    assert.deepEqual(args.where.userId, ownerId);
    assert.deepEqual(args.where.otpHash, { not: null });
    assert.equal(args.where.usedAt, null);
    assert.deepEqual(args.where.attempts, { lt: OTP_MAX_ATTEMPTS });
    assert.ok(args.where.expiresAt.gt instanceof Date);
    return { id: "d".repeat(24), otpHash, attempts: 0 };
  });
  stubMethod(t, prisma.passwordResetToken, "updateMany", async (args) => { claim = args; return { count: 1 }; });
  const result = await verifyOtp({ email: owner.email, otp: code, portal: "gym", gymId });
  assert.deepEqual(queried.where, { gymId_email: { gymId, email: owner.email } });
  assert.equal(typeof result.verificationToken, "string");
  assert.ok(result.verificationToken.length >= 40);
  assert.notEqual(result.verificationToken, code);
  assert.equal(claim.data.usedAt, claim.data.verifiedAt);
  assert.equal(claim.data.verificationTokenHash, hashValue(result.verificationToken));
  assert.equal(claim.data.expiresAt.getTime() - claim.data.verifiedAt.getTime(), OTP_TTL_MS);
});

test("five incorrect OTP attempts lock the code and a sixth attempt cannot increment it", async (t) => {
  configureMail(t);
  const otpHash = await bcrypt.hash(code, 4);
  let attempts = 0;
  stubMethod(t, prisma.user, "findUnique", async () => owner);
  stubMethod(t, prisma.passwordResetToken, "findFirst", async () => attempts < OTP_MAX_ATTEMPTS ? { id: "e".repeat(24), otpHash, attempts } : null);
  stubMethod(t, prisma.passwordResetToken, "updateMany", async ({ data }) => { attempts += data.attempts.increment; return { count: 1 }; });
  for (let index = 0; index < OTP_MAX_ATTEMPTS + 1; index += 1) {
    await assert.rejects(verifyOtp({ email: owner.email, otp: "999999", portal: "gym", gymId }), { code: "OTP_INVALID", status: 400 });
  }
  assert.equal(attempts, OTP_MAX_ATTEMPTS);
});

test("expired, reused and cross-tenant OTPs are rejected", async (t) => {
  configureMail(t);
  stubMethod(t, prisma.user, "findUnique", async ({ where }) => where.gymId_email.gymId === gymId ? owner : null);
  let otpQuery;
  stubMethod(t, prisma.passwordResetToken, "findFirst", async (query) => { otpQuery = query; return null; });
  await assert.rejects(verifyOtp({ email: owner.email, otp: code, portal: "gym", gymId }), { code: "OTP_INVALID" });
  assert.equal(otpQuery.where.usedAt, null);
  assert.ok(otpQuery.where.expiresAt.gt instanceof Date);
  await assert.rejects(verifyOtp({ email: owner.email, otp: code, portal: "gym", gymId: "f".repeat(24) }), { code: "OTP_INVALID" });
});

test("admin OTPs are scoped only to active platform administrators", async (t) => {
  configureMail(t);
  let adminQuery;
  stubMethod(t, prisma.platformAdmin, "findUnique", async (args) => { adminQuery = args; return admin; });
  let createData;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    $queryRaw: async () => {},
    passwordResetToken: {
      findFirst: async () => null,
      deleteMany: async () => ({ count: 0 }),
      create: async ({ data }) => { createData = data; return { id: data.id }; },
    },
  }));
  const sent = [];
  stubMethod(t, emailService, "sendFitnessSphereEmail", async (message) => { sent.push(message); return { accepted: [message.to] }; });
  assert.deepEqual(await requestOtp({ email: admin.email, portal: "platform" }), { emailDeliveryConfigured: true, emailAccepted: true });
  assert.deepEqual(adminQuery.where, { email: admin.email });
  assert.equal(createData.platformAdminId, adminId);
  assert.equal(createData.userId, undefined);
  assert.equal(sent[0].to, admin.email);
  assert.match(sent[0].portal, /ADMIN PORTAL/);
});

test("platform admin can verify only a platform-scoped OTP", async (t) => {
  configureMail(t);
  const otpHash = await bcrypt.hash(code, 4);
  stubMethod(t, prisma.platformAdmin, "findUnique", async ({ where }) => where.email === admin.email ? admin : null);
  stubMethod(t, prisma.user, "findUnique", async () => assert.fail("platform OTP must not query gym users"));
  stubMethod(t, prisma.passwordResetToken, "findFirst", async ({ where }) => {
    assert.equal(where.platformAdminId, adminId);
    assert.equal(where.userId, undefined);
    return { id: "3".repeat(24), otpHash, attempts: 0 };
  });
  let claim;
  stubMethod(t, prisma.passwordResetToken, "updateMany", async (args) => { claim = args; return { count: 1 }; });
  const result = await verifyOtp({ email: admin.email, otp: code, portal: "platform" });
  assert.equal(claim.where.id, "3".repeat(24));
  assert.equal(claim.data.verificationTokenHash, hashValue(result.verificationToken));
});

test("owner password reset hashes the password, consumes the grant once, and invalidates sessions", async (t) => {
  const sent = configureMail(t);
  const verificationToken = cryptoRandomToken();
  const verifiedAt = new Date();
  const resetRecord = { id: "1".repeat(24), userId: ownerId, platformAdminId: null, tokenHash: "unused", usedAt: verifiedAt, verifiedAt, verificationTokenHash: hashValue(verificationToken), expiresAt: new Date(Date.now() + 60_000), user: owner, platformAdmin: null };
  let updateQuery;
  let userUpdate;
  let deleteQuery;
  let grantConsumed = false;
  stubMethod(t, prisma.passwordResetToken, "findUnique", async (args) => { assert.equal(args.where.verificationTokenHash, hashValue(verificationToken)); return grantConsumed ? null : resetRecord; });
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    passwordResetToken: {
      updateMany: async (args) => { updateQuery = args; grantConsumed = true; return { count: 1 }; },
      deleteMany: async (args) => { deleteQuery = args; return { count: 0 }; },
    },
    user: { updateMany: async (args) => { userUpdate = args; return { count: 1 }; } },
    platformAdmin: { updateMany: async () => assert.fail("owner reset must not update platform admin") },
  }));
  const password = "ChangedPassword123";
  await resetPasswordWithOtp({ verificationToken, password, portal: "gym", gymId });
  assert.equal(updateQuery.where.verificationTokenHash, hashValue(verificationToken));
  assert.equal(updateQuery.data.verificationTokenHash, null);
  assert.equal(userUpdate.where.gymId, gymId);
  assert.equal(userUpdate.where.role, "GYM_OWNER");
  assert.equal(userUpdate.data.passwordChangedAt instanceof Date, true);
  assert.equal(await bcrypt.compare(password, userUpdate.data.passwordHash), true);
  assert.deepEqual(deleteQuery.where, { userId: ownerId, id: { not: resetRecord.id } });
  assert.equal(sent.at(-1).actionUrl, undefined);
  await assert.rejects(resetPasswordWithOtp({ verificationToken, password, portal: "gym", gymId }), { code: "OTP_INVALID" });
});

test("platform admin reset updates only the platform password and invalidates its session timestamp", async (t) => {
  const sent = configureMail(t);
  const verificationToken = cryptoRandomToken();
  const verifiedAt = new Date();
  const resetRecord = { id: "4".repeat(24), userId: null, platformAdminId: adminId, usedAt: verifiedAt, verifiedAt, verificationTokenHash: hashValue(verificationToken), expiresAt: new Date(Date.now() + 60_000), user: null, platformAdmin: admin };
  let adminUpdate;
  stubMethod(t, prisma.passwordResetToken, "findUnique", async () => resetRecord);
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    passwordResetToken: { updateMany: async () => ({ count: 1 }), deleteMany: async () => ({ count: 0 }) },
    platformAdmin: { updateMany: async (args) => { adminUpdate = args; return { count: 1 }; } },
    user: { updateMany: async () => assert.fail("admin OTP must not update gym users") },
  }));
  await resetPasswordWithOtp({ verificationToken, password: "AdminChanged123", portal: "platform" });
  assert.deepEqual(adminUpdate.where, { id: adminId, isActive: true });
  assert.equal(adminUpdate.data.passwordChangedAt instanceof Date, true);
  assert.equal(await bcrypt.compare("AdminChanged123", adminUpdate.data.passwordHash), true);
  assert.match(sent.at(-1).portal, /ADMIN PORTAL/);
});

test("admin reset cannot consume an owner grant and an expired or reused grant is rejected", async (t) => {
  configureMail(t);
  const verificationToken = cryptoRandomToken();
  const verifiedAt = new Date(Date.now() - OTP_TTL_MS - 1000);
  const expired = { id: "2".repeat(24), userId: ownerId, platformAdminId: null, usedAt: verifiedAt, verifiedAt, verificationTokenHash: hashValue(verificationToken), expiresAt: new Date(Date.now() - 1000), user: owner, platformAdmin: null };
  stubMethod(t, prisma.passwordResetToken, "findUnique", async () => expired);
  await assert.rejects(resetPasswordWithOtp({ verificationToken, password: "ChangedPassword123", portal: "platform" }), { code: "OTP_INVALID" });
  await assert.rejects(resetPasswordWithOtp({ verificationToken, password: "ChangedPassword123", portal: "gym", gymId }), { code: "OTP_INVALID" });
});

function cryptoRandomToken() {
  return require("node:crypto").randomBytes(32).toString("base64url");
}
