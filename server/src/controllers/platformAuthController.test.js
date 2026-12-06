const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const {
  getPlatformAdminMe,
  getPlatformOverview,
  loginPlatformAdmin,
  logoutPlatformAdmin,
} = require("./platformAuthController");

const admin = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", name: "Platform Operator", email: "admin@example.test", isActive: true };

test("platform login normalizes email, verifies password, records login, and sets a separate session cookie", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-platform-secret-with-sufficient-randomness";
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const passwordHash = await bcrypt.hash("correct-platform-password", 4);
  let query;
  let update;
  stubMethod(t, prisma.platformAdmin, "findUnique", async (args) => { query = args; return { ...admin, passwordHash }; });
  stubMethod(t, prisma.platformAdmin, "update", async (args) => { update = args; });
  const res = createResponse();
  await loginPlatformAdmin({ body: { email: " ADMIN@EXAMPLE.TEST ", password: "correct-platform-password" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(query.where, { email: "admin@example.test" });
  assert.equal(update.where.id, admin.id);
  assert.equal(res.cookieValue.name, "platformAccessToken");
  assert.equal(res.cookieValue.options.httpOnly, true);
  assert.equal("passwordHash" in res.body.admin, false);
});

test("platform login uses one generic error for unknown users and bad passwords", async (t) => {
  stubMethod(t, prisma.platformAdmin, "findUnique", async () => null);
  const res = createResponse();
  await loginPlatformAdmin({ body: { email: "missing@example.test", password: "some-password" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Invalid email or password.");
});

test("platform login rejects invalid input before querying", async (t) => {
  let queries = 0;
  stubMethod(t, prisma.platformAdmin, "findUnique", async () => { queries += 1; });
  const res = createResponse();
  await loginPlatformAdmin({ body: { email: "bad", password: "" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(queries, 0);
});

test("platform session endpoints serialize only safe administrator and overview fields", async (t) => {
  let gymCount = 0;
  stubMethod(t, prisma.gym, "count", async ({ where } = {}) => { gymCount += 1; return where?.status === "active" ? 3 : where?.status === "suspended" ? 1 : 4; });
  stubMethod(t, prisma.saasSubscription, "count", async () => 2);
  stubMethod(t, prisma.platformInvoice, "aggregate", async () => ({ _sum: { amount: "1250.00" }, _count: { _all: 2 } }));
  const me = createResponse();
  getPlatformAdminMe({ platformAdmin: { ...admin, isActive: true } }, me);
  assert.deepEqual(me.body.admin, { id: admin.id, name: admin.name, email: admin.email });
  const overview = createResponse();
  await getPlatformOverview({}, overview, (error) => { throw error; });
  assert.deepEqual(overview.body.overview, { totalGyms: 4, activeGyms: 3, suspendedGyms: 1, subscribedGyms: 2, outstandingInvoices: 2, outstandingAmount: 1250 });
  assert.equal(gymCount, 3);
});

test("platform logout clears only the dedicated platform cookie", () => {
  const res = createResponse();
  logoutPlatformAdmin({}, res);
  assert.equal(res.clearedCookie.name, "platformAccessToken");
});

