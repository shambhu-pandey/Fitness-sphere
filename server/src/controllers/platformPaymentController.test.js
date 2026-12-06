const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { listPaymentAccounts, listPlatformPayments, updatePaymentAccountStatus } = require("./platformPaymentController");

test("payment account filtering includes gyms without an account in not_started and composes search", async (t) => {
  let query;
  stubMethod(t, prisma.gym, "findMany", async (args) => { query = args; return []; });
  stubMethod(t, prisma.gym, "count", async () => 0);
  const res = createResponse();
  await listPaymentAccounts({ query: { status: "not_started", search: "north gym", page: "2", limit: "10" } }, res, (error) => { throw error; });

  assert.deepEqual(query.where.AND[0], { OR: [
    { paymentAccount: { is: { status: "not_started" } } },
    { paymentAccount: { is: null } },
  ] });
  assert.deepEqual(query.where.AND[1].OR[0], { gymName: { contains: "north gym", mode: "insensitive" } });
  assert.equal(query.skip, 10);
  assert.equal(res.statusCode, 200);
});

test("payment account activation requires an account ID and rejected accounts need a reason", async (t) => {
  stubMethod(t, prisma.gym, "findUnique", async () => ({ id: "a".repeat(24), gymName: "Gym", slug: "gym" }));
  const req = { params: { gymId: "a".repeat(24) }, platformAdmin: { id: "b".repeat(24) } };
  const activation = createResponse();
  await updatePaymentAccountStatus({ ...req, body: { status: "active" } }, activation, (error) => { throw error; });
  assert.equal(activation.statusCode, 400);
  const rejection = createResponse();
  await updatePaymentAccountStatus({ ...req, body: { status: "rejected" } }, rejection, (error) => { throw error; });
  assert.equal(rejection.statusCode, 400);
});

test("payment account status updates atomically record the linked gym and acting admin", async (t) => {
  const gymId = "a".repeat(24);
  let upsert;
  let audit;
  stubMethod(t, prisma.gym, "findUnique", async () => ({ id: gymId, gymName: "North Gym", slug: "north-gym" }));
  stubMethod(t, prisma.gymPaymentAccount, "findUnique", async () => ({ gymId, status: "pending", requestedAt: new Date("2026-12-01T00:00:00Z") }));
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    gymPaymentAccount: { upsert: async (args) => { upsert = args; return { id: "c".repeat(24), gymId, ...args.create }; } },
    platformAuditLog: { create: async (args) => { audit = args; return args.data; } },
  }));
  const res = createResponse();
  await updatePaymentAccountStatus({
    params: { gymId },
    body: { status: "active", razorpayAccountId: "acc_123456" },
    platformAdmin: { id: "b".repeat(24) },
  }, res, (error) => { throw error; });

  assert.equal(res.statusCode, 200);
  assert.equal(upsert.where.gymId, gymId);
  assert.equal(upsert.create.status, "active");
  assert.equal(upsert.create.razorpayAccountId, "acc_123456");
  assert.equal(audit.data.platformAdminId, "b".repeat(24));
  assert.equal(audit.data.metadata.to, "active");
});

test("platform payment summaries keep captured totals separated by currency", async (t) => {
  let groupBy;
  stubMethod(t, prisma.platformPayment, "findMany", async () => []);
  stubMethod(t, prisma.platformPayment, "count", async () => 0);
  stubMethod(t, prisma.platformPayment, "groupBy", async (args) => {
    groupBy = args;
    return [
      { currency: "INR", _sum: { amount: 2400 } },
      { currency: "USD", _sum: { amount: 30 } },
    ];
  });
  const res = createResponse();
  await listPlatformPayments({ query: { status: "all" } }, res, (error) => { throw error; });

  assert.deepEqual(groupBy.by, ["currency"]);
  assert.deepEqual(res.body.summary.capturedByCurrency, [
    { currency: "INR", amount: 2400 },
    { currency: "USD", amount: 30 },
  ]);
});
