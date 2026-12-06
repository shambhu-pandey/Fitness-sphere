const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { refreshSaasSubscription } = require("./saasSubscriptionService");
const { stubMethod } = require("../tests/runtimeTestUtils");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";

const createSubscription = (status, trialEndAt, gracePeriodEndAt) => ({
  id: "bbbbbbbbbbbbbbbbbbbbbbbb",
  gymId,
  planId: "cccccccccccccccccccccccc",
  status,
  trialEndAt,
  gracePeriodEndAt,
  plan: { id: "cccccccccccccccccccccccc", code: "starter" },
});

test("expired trial past its grace period suspends the subscription and gym", async (t) => {
  const now = new Date("2026-02-01T00:00:00.000Z");
  let subscription = createSubscription(
    "trialing",
    new Date("2026-01-10T00:00:00.000Z"),
    new Date("2026-01-17T00:00:00.000Z")
  );
  let update;
  let gymUpdate;

  stubMethod(t, prisma.saasSubscription, "findUnique", async () => subscription);
  stubMethod(t, prisma.saasSubscription, "updateMany", async (args) => {
    update = args;
    subscription = { ...subscription, ...args.data };
    return { count: 1 };
  });
  stubMethod(t, prisma.gym, "updateMany", async (args) => {
    gymUpdate = args;
    return { count: 1 };
  });

  const result = await refreshSaasSubscription(gymId, now);
  assert.equal(update.data.status, "suspended");
  assert.equal(result.status, "suspended");
  assert.equal(gymUpdate.where.id, gymId);
  assert.equal(gymUpdate.data.status, "suspended");
});

test("expired trial remains past due while its grace period is still active", async (t) => {
  const now = new Date("2026-01-15T00:00:00.000Z");
  let subscription = createSubscription(
    "trialing",
    new Date("2026-01-10T00:00:00.000Z"),
    new Date("2026-01-17T00:00:00.000Z")
  );
  let gymUpdated = false;

  stubMethod(t, prisma.saasSubscription, "findUnique", async () => subscription);
  stubMethod(t, prisma.saasSubscription, "updateMany", async (args) => {
    subscription = { ...subscription, ...args.data };
    return { count: 1 };
  });
  stubMethod(t, prisma.gym, "updateMany", async () => {
    gymUpdated = true;
    return { count: 1 };
  });

  const result = await refreshSaasSubscription(gymId, now);
  assert.equal(result.status, "past_due");
  assert.equal(gymUpdated, false);
});
