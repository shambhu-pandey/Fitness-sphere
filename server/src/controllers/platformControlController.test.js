const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const {
  createSaasPlan, getControlOverview, listPlatformGyms, updatePlatformGymStatus,
  updatePlatformSubscription,
} = require("./platformControlController");

test("platform overview aggregates real gym, application, subscription, MRR and audit queries", async (t) => {
  stubMethod(t, prisma, "$queryRaw", async () => [{ total: 12, active: 8, inactive: 1, suspended: 3, pending: 4, under_review: 2, trials: 3, paid_subscriptions: 5, past_due: 1, expired: 2, revenue: 100, supported: 1 }]);
  stubMethod(t, prisma.saasSubscription, "findMany", async () => [{ id: "s", trialEndAt: new Date(), gym: { id: "g", gymName: "Gym", slug: "gym" }, plan: { name: "Starter" } }]);
  stubMethod(t, prisma.gym, "findMany", async () => []);
  stubMethod(t, prisma.platformAuditLog, "findMany", async () => []);
  const res = createResponse();
  await getControlOverview({}, res, (error) => { throw error; });
  assert.equal(res.body.overview.totalGyms, 12);
  assert.equal(res.body.overview.pendingApplications, 4);
  assert.equal(res.body.overview.underReviewApplications, 2);
  assert.equal(res.body.overview.monthlyRecurringRevenue, 100);
  assert.equal(res.body.overview.upcomingTrials.length, 1);
});

test("gym search and filters are applied only to platform gym queries", async (t) => {
  let query;
  stubMethod(t, prisma.gym, "findMany", async (args) => { query = args; return []; });
  stubMethod(t, prisma.gym, "count", async () => 0);
  const res = createResponse();
  await listPlatformGyms({ query: { search: "owner@example.test", status: "active", subscription: "trial", page: "2", limit: "10" } }, res, (error) => { throw error; });
  assert.equal(query.where.status, "active");
  assert.equal(query.where.OR[2].users.some.email.contains, "owner@example.test");
  assert.deepEqual(query.where.saasSubscription.is, { status: "trialing" });
  assert.equal(query.skip, 10);
  assert.equal(res.body.total, 0);
});

test("gym suspension persists without deleting data and creates an audit record atomically", async (t) => {
  const gymId = "a".repeat(24);
  let changed;
  let audit;
  stubMethod(t, prisma.gym, "findUnique", async () => ({ id: gymId, gymName: "Fit Gym", status: "active" }));
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    gym: { update: async (args) => { changed = args; return { id: gymId, ...args.data }; } },
    platformAuditLog: { create: async (args) => { audit = args; return args.data; } },
  }));
  const res = createResponse();
  await updatePlatformGymStatus({ params: { id: gymId }, body: { action: "suspend" }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.equal(changed.data.status, "suspended");
  assert.equal(audit.data.action, "gym.suspend");
  assert.equal(audit.data.metadata.from, "active");
});

test("invalid gym status changes are rejected before database access", async (t) => {
  stubMethod(t, prisma.gym, "findUnique", async () => { throw new Error("must not query"); });
  const res = createResponse();
  await updatePlatformGymStatus({ params: { id: "a".repeat(24) }, body: { action: "delete" }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
});

test("trial extension updates the stored dates and does not create a charge", async (t) => {
  const id = "a".repeat(24);
  const end = new Date("2026-12-20T00:00:00.000Z");
  let update;
  let audit;
  stubMethod(t, prisma.saasSubscription, "findUnique", async () => ({ id, status: "trialing", trialEndAt: end, plan: { code: "starter", name: "Starter" }, gym: { id: "c".repeat(24), gymName: "Gym" } }));
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    saasSubscription: { update: async (args) => { update = args; return { id, ...args.data, status: "trialing" }; } },
    platformAuditLog: { create: async (args) => { audit = args; return args.data; } },
  }));
  const res = createResponse();
  await updatePlatformSubscription({ params: { id }, body: { action: "extend_trial", days: 14 }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(update.data.trialEndAt.getTime(), end.getTime() + 14 * 86400000);
  assert.equal(update.data.gracePeriodEndAt.getTime(), end.getTime() + 21 * 86400000);
  assert.equal(res.body.billingAction, "none");
  assert.equal(audit.data.action, "subscription.extend_trial");
});

test("SaaS plan creation validates fields and records the admin action", async (t) => {
  let audit;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    saasPlan: { create: async ({ data }) => ({ id: "a".repeat(24), ...data }) },
    platformAuditLog: { create: async (args) => { audit = args; return args.data; } },
  }));
  const res = createResponse();
  await createSaasPlan({ body: { code: "professional", name: "Professional", monthlyPrice: 499, yearlyPrice: 4990, currency: "INR", features: ["Reports"] }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.plan.code, "professional");
  assert.equal(audit.data.action, "saasPlan.created");
  const invalid = createResponse();
  await createSaasPlan({ body: { code: "x", name: "x" }, platformAdmin: { id: "b".repeat(24) } }, invalid, (error) => { throw error; });
  assert.equal(invalid.statusCode, 400);
});
