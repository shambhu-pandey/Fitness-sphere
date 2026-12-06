const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { stubMethod } = require("../tests/runtimeTestUtils");
const { acceptOwnerInvitation, generateUniqueSlug, issueOwnerInvitation, provisionApprovedApplication, registerGymOwner, slugBase, tokenHash } = require("./gymProvisioningService");

const ensureInvitationDelegate = (t) => {
  if (prisma.ownerInvitation) return prisma.ownerInvitation;
  const delegate = {};
  prisma.ownerInvitation = delegate;
  t.after(() => { delete prisma.ownerInvitation; });
  return delegate;
};

const appId = "a".repeat(24);
const adminId = "b".repeat(24);
const gymId = "c".repeat(24);
const ownerId = "d".repeat(24);
const application = {
  id: appId, status: "approved", provisioningStatus: "approved", gymName: "BMW Gym",
  email: "gym@example.test", phone: "1234567890", ownerName: "Owner",
  ownerEmail: "owner@example.test", ownerPhone: "9876543210",
  address: { city: "Sasaram", state: "Bihar" }, description: "A gym",
  websiteDetails: { facilities: ["Weights"], brandColors: { primary: "#d1ad55" } },
};

const setupEnvironment = (t) => {
  const old = Object.fromEntries(["BASE_DOMAIN", "CLIENT_URL", "NODE_ENV", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"].map((key) => [key, process.env[key]]));
  process.env.BASE_DOMAIN = "bmw-gym.com";
  process.env.CLIENT_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  for (const key of ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"]) delete process.env[key];
  t.after(() => Object.entries(old).forEach(([key, value]) => value === undefined ? delete process.env[key] : process.env[key] = value));
};

test("slug normalization is URL-safe and collision checks reserve a numbered hostname", async (t) => {
  assert.equal(slugBase("  BMW Gym & Fitness! "), "bmw-gym-fitness");
  let gymChecks = 0;
  const tx = { gym: { findUnique: async () => (++gymChecks === 1 ? { id: gymId } : null) }, gymDomain: { findUnique: async () => null } };
  const slug = await generateUniqueSlug(tx, "BMW Gym", "bmw-gym.com");
  assert.equal(slug, "bmw-gym-2");
  assert.equal(await generateUniqueSlug({ gym: { findUnique: async () => null }, gymDomain: { findUnique: async () => null } }, "Admin", "bmw-gym.com"), "admin-2");
});

test("approved application provisions tenant, owner, invitation, trial, and reserved domain atomically", async (t) => {
  setupEnvironment(t);
  const creates = {};
  const tx = {
    gymApplication: {
      findUnique: async () => application,
      update: async ({ data }) => { creates.applicationUpdate = data; return data; },
    },
    saasPlan: { findUnique: async () => ({ id: "e".repeat(24), isActive: true, code: "starter" }) },
    gym: {
      findUnique: async () => null,
      create: async ({ data }) => { creates.gym = data; return data; },
    },
    gymDomain: {
      findUnique: async () => null,
      create: async ({ data }) => { creates.domain = data; return data; },
    },
    user: { create: async ({ data, select }) => { creates.user = data; creates.userSelect = select; return { id: data.id, email: data.email }; } },
    saasSubscription: { create: async ({ data }) => { creates.subscription = data; return data; } },
    ownerInvitation: { create: async ({ data }) => { creates.invitation = data; return data; } },
    platformAuditLog: { create: async ({ data }) => { creates.audit = data; return data; } },
  };
  stubMethod(t, prisma, "$transaction", async (callback) => callback(tx));
  let detailCalls = 0;
  const details = { ...application, provisioningStatus: "provisioned", gym: { id: gymId, gymName: "BMW Gym", slug: "bmw-gym", users: [{ id: ownerId, name: "Owner", email: "owner@example.test", status: "inactive" }], domains: [{ hostname: "bmw-gym.bmw-gym.com", status: "reserved" }], invitations: [{ status: "pending" }], saasSubscription: { status: "trialing", trialStartAt: new Date(), trialEndAt: new Date(), plan: { name: "Starter", code: "starter" } } } };
  stubMethod(t, prisma.gymApplication, "findUnique", async () => { detailCalls += 1; return details; });
  stubMethod(t, ensureInvitationDelegate(t), "update", async ({ data }) => data);

  const result = await provisionApprovedApplication({ applicationId: appId, platformAdminId: adminId });
  assert.equal(result.application.gym.id, gymId);
  assert.equal(result.invitationDelivery, "development_link");
  assert.match(result.invitationUrl, /accept-invitation\?token=/);
  assert.equal(creates.gym.applicationId, appId);
  assert.equal(creates.gym.slug, "bmw-gym");
  assert.equal(creates.gym.websiteSettings.primaryColor, "#d1ad55");
  assert.equal(creates.user.role, "GYM_OWNER");
  assert.equal(creates.user.status, "inactive");
  assert.deepEqual(creates.userSelect, { id: true, email: true });
  assert.notEqual(creates.user.passwordHash, "");
  assert.equal(creates.subscription.status, "trialing");
  assert.equal(creates.subscription.trialEndAt.getTime() - creates.subscription.trialStartAt.getTime(), 7 * 24 * 60 * 60 * 1000);
  assert.equal(creates.domain.hostname, "bmw-gym.bmw-gym.com");
  assert.equal(creates.domain.status, "reserved");
  assert.equal(creates.invitation.tokenHash.length, 64);
  assert.notEqual(creates.invitation.tokenHash, new URL(result.invitationUrl).searchParams.get("token"));
  assert.equal(creates.applicationUpdate.provisionedBy, adminId);
  assert.equal(creates.audit.action, "gymApplication.provisioned");
  assert.equal(detailCalls, 2);
});

test("retrying a provisioned application returns existing details without creating duplicate records", async (t) => {
  setupEnvironment(t);
  let writes = 0;
  const tx = { gymApplication: { findUnique: async () => ({ ...application, provisioningStatus: "provisioned", gym: { id: gymId, slug: "bmw-gym" } }) } };
  stubMethod(t, prisma, "$transaction", async (callback) => callback(tx));
  stubMethod(t, prisma.gymApplication, "findUnique", async () => ({ ...application, provisioningStatus: "provisioned", gym: { id: gymId, slug: "bmw-gym" } }));
  stubMethod(t, prisma.gymApplication, "updateMany", async () => { writes += 1; });
  const result = await provisionApprovedApplication({ applicationId: appId, platformAdminId: adminId });
  assert.equal(result.alreadyProvisioned, true);
  assert.equal(result.invitationUrl, undefined);
  assert.equal(writes, 0);
});

test("failed provisioning records a recoverable failure state", async (t) => {
  setupEnvironment(t);
  const tx = {
    gymApplication: { findUnique: async () => application },
    saasPlan: { findUnique: async () => ({ id: "e".repeat(24), isActive: true }) },
    gym: { findUnique: async () => null, create: async () => { throw new Error("simulated write failure"); } },
    gymDomain: { findUnique: async () => null },
  };
  stubMethod(t, prisma, "$transaction", async (callback) => callback(tx));
  let failure;
  stubMethod(t, prisma.gymApplication, "updateMany", async ({ where, data }) => { failure = { where, data }; });
  await assert.rejects(provisionApprovedApplication({ applicationId: appId, platformAdminId: adminId }), /simulated write failure/);
  assert.equal(failure.data.provisioningStatus, "failed");
  assert.match(failure.data.provisioningError, /simulated write failure/);
  assert.equal(failure.where.provisioningStatus.not, "provisioned");
});

test("direct platform registration rejects duplicate owner emails before creating an approved application", async (t) => {
  let created = false;
  const tx = {
    saasPlan: { findUnique: async () => ({ id: "e".repeat(24), isActive: true }) },
    gymApplication: {
      findFirst: async () => ({ id: appId, status: "approved", provisioningStatus: "provisioned" }),
      create: async () => { created = true; },
    },
    user: { findFirst: async () => { throw new Error("owner lookup should not run after duplicate application"); } },
  };
  stubMethod(t, prisma, "$transaction", async (callback) => callback(tx));
  await assert.rejects(registerGymOwner({ applicationData: application, planCode: "starter", platformAdminId: adminId }), (error) => error.code === "APPLICATION_ALREADY_EXISTS");
  assert.equal(created, false);
});

test("owner invitation acceptance activates the scoped account and is single-use", async (t) => {
  const token = "a".repeat(48);
  const invitation = { id: "f".repeat(24), gymId, userId: ownerId, tokenHash: tokenHash(token), status: "pending", expiresAt: new Date(Date.now() + 60_000) };
  let inviteUpdate;
  let userUpdate;
  let invitationLookup;
  const tx = {
    ownerInvitation: { updateMany: async ({ data }) => { inviteUpdate = data; return { count: 1 }; } },
    user: { update: async ({ where, data }) => { userUpdate = { where, data }; } },
  };
  stubMethod(t, ensureInvitationDelegate(t), "findUnique", async (args) => { invitationLookup = args; return invitation; });
  stubMethod(t, prisma, "$transaction", async (callback) => callback(tx));
  stubMethod(t, prisma.gym, "findUnique", async () => ({ slug: "bmw-gym" }));
  const result = await acceptOwnerInvitation({ token, password: "correct-horse-battery" });
  assert.equal(result.gymSlug, "bmw-gym");
  assert.deepEqual(invitationLookup.select, { id: true, gymId: true, userId: true, tokenHash: true, status: true, expiresAt: true });
  assert.equal(inviteUpdate.status, "accepted");
  assert.equal(userUpdate.where.gymId_id.gymId, gymId);
  assert.equal(userUpdate.data.status, "active");
  assert.notEqual(userUpdate.data.passwordHash, "correct-horse-battery");
  assert.match(userUpdate.data.passwordHash, /^\$2/);
});

test("expired and previously accepted invitation tokens cannot set a password", async (t) => {
  const token = "z".repeat(48);
  const base = { id: "1".repeat(24), gymId, userId: ownerId, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() - 1000) };
  let expiredUpdate;
  const invitationDelegate = ensureInvitationDelegate(t);
  stubMethod(t, invitationDelegate, "findUnique", async () => ({ ...base, status: "pending" }));
  stubMethod(t, invitationDelegate, "updateMany", async (args) => { expiredUpdate = args; });
  await assert.rejects(acceptOwnerInvitation({ token, password: "correct-horse-battery" }), (error) => error.code === "INVITATION_EXPIRED");
  assert.equal(expiredUpdate.data.status, "expired");
  stubMethod(t, invitationDelegate, "findUnique", async () => ({ ...base, status: "accepted", expiresAt: new Date(Date.now() + 60_000) }));
  await assert.rejects(acceptOwnerInvitation({ token, password: "correct-horse-battery" }), (error) => error.code === "INVITATION_USED");
});

test("resending an owner invitation rotates the stored hash and returns only a development link", async (t) => {
  setupEnvironment(t);
  stubMethod(t, prisma.gymApplication, "findUnique", async () => ({
    ...application,
    gym: { id: gymId, gymName: "BMW Gym", slug: "bmw-gym", users: [{ id: ownerId, name: "Owner", email: "owner@example.test", status: "inactive" }], domains: [], invitations: [], saasSubscription: null },
  }));
  let upsertArgs;
  const delegate = ensureInvitationDelegate(t);
  stubMethod(t, delegate, "upsert", async (args) => { upsertArgs = args; return { id: "1".repeat(24) }; });
  stubMethod(t, delegate, "update", async () => ({}));
  const result = await issueOwnerInvitation(appId);
  assert.equal(result.delivery, "development_link");
  assert.match(result.invitationUrl, /accept-invitation\?token=/);
  assert.equal(upsertArgs.where.gymId_email.email, "owner@example.test");
  assert.equal(upsertArgs.create.tokenHash.length, 64);
  assert.notEqual(upsertArgs.create.tokenHash, new URL(result.invitationUrl).searchParams.get("token"));
});

test("invitation acceptance loses safely when another request already claimed the token", async (t) => {
  const token = "q".repeat(48);
  const invitation = { id: "2".repeat(24), gymId, userId: ownerId, tokenHash: tokenHash(token), status: "pending", expiresAt: new Date(Date.now() + 60_000) };
  stubMethod(t, ensureInvitationDelegate(t), "findUnique", async () => invitation);
  stubMethod(t, prisma, "$transaction", async (callback) => callback({ ownerInvitation: { updateMany: async () => ({ count: 0 }) }, user: { update: async () => assert.fail("user must not be activated") } }));
  await assert.rejects(acceptOwnerInvitation({ token, password: "correct-horse-battery" }), (error) => error.code === "INVITATION_USED");
});
