const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { login, attendance } = require("./memberPortalController");
const { login: ownerLogin } = require("./authController");
const { createRequest } = require("./memberPortalController");
const { createMemberOrderForRequest } = require("./paymentController");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const userId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const memberId = "cccccccccccccccccccccccc";

test("member login uses a separate member cookie and tenant-scoped member lookup", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "member-portal-controller-test-secret";
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const passwordHash = await bcrypt.hash("a-long-member-password", 4);
  let userQuery;
  let memberCalls = 0;
  stubMethod(t, prisma.user, "findUnique", async (query) => { userQuery = query; return { id: userId, gymId, name: "Portal Member", email: "member@example.test", passwordHash, phone: "1234567890", role: "GYM_MEMBER", status: "active" }; });
  stubMethod(t, prisma.member, "findFirst", async () => { memberCalls += 1; return memberCalls === 1 ? { id: memberId } : { id: memberId, gymId, memberCode: "FS-100", status: "active", profileImageKey: "" }; });
  stubMethod(t, prisma.user, "update", async () => ({}));
  stubMethod(t, prisma.membership, "findFirst", async () => null);
  const res = createResponse();
  await login({ gym: { id: gymId }, body: { email: " MEMBER@example.test ", password: "a-long-member-password" } }, res, (error) => { throw error; });
  assert.equal(userQuery.where.gymId_email.gymId, gymId);
  assert.equal(userQuery.where.gymId_email.email, "member@example.test");
  assert.equal(res.cookieValue.name, "memberAccessToken");
  assert.equal(res.cookieValue.options.httpOnly, true);
  assert.equal(jwt.verify(res.cookieValue.value, process.env.JWT_SECRET).type, "member_portal");
  assert.equal(res.body.member.id, memberId);
  assert.equal("passwordHash" in res.body.member, false);
});

test("gym staff login rejects member accounts", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "member-portal-controller-test-secret";
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  stubMethod(t, prisma.user, "findUnique", async () => ({ id: userId, gymId, passwordHash: "unused", role: "GYM_MEMBER", status: "active" }));
  let updated = false;
  stubMethod(t, prisma.user, "update", async () => { updated = true; });
  const res = createResponse();
  await ownerLogin({ gym: { id: gymId }, body: { email: "member@example.test", password: "password" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 401);
  assert.equal(res.cookieValue, undefined);
  assert.equal(updated, false);
});

test("member attendance honors both tenant/member scope, date filters, and bounded pagination", async (t) => {
  let findQuery;
  let countQuery;
  stubMethod(t, prisma.attendance, "findMany", async (query) => { findQuery = query; return []; });
  stubMethod(t, prisma.attendance, "count", async (query) => { countQuery = query; return 0; });
  const res = createResponse();
  await attendance({ gym: { id: gymId }, member: { id: memberId }, query: { page: "2", limit: "12", from: "2026-01-01", to: "2026-01-31" } }, res, (error) => { throw error; });
  assert.deepEqual(findQuery.where, { gymId, memberId, attendanceDate: { gte: new Date("2026-01-01T00:00:00.000Z"), lte: new Date("2026-01-31T00:00:00.000Z") } });
  assert.deepEqual(countQuery.where, findQuery.where);
  assert.equal(findQuery.skip, 12);
  assert.equal(findQuery.take, 12);
  assert.equal(res.body.total, 0);
  assert.equal(res.body.page, 2);
});

test("member purchase request cannot select a plan outside the resolved gym", async (t) => {
  let query;
  stubMethod(t, prisma.membershipPlan, "findFirst", async (args) => { query = args; return null; });
  const res = createResponse();
  await createRequest({ gym: { id: gymId }, member: { id: memberId }, user: { id: userId, name: "Member" }, body: { requestType: "purchase", requestedPlanId: "dddddddddddddddddddddddd" } }, res, (error) => { throw error; });
  assert.deepEqual(query.where, { id: "dddddddddddddddddddddddd", gymId, status: "active", isPublic: true });
  assert.equal(res.statusCode, 404);
});

test("member payment order rejects a request that is not approved", async (t) => {
  let query;
  stubMethod(t, prisma.memberPortalRequest, "findFirst", async (args) => { query = args; return null; });
  const res = createResponse();
  await createMemberOrderForRequest({ gym: { id: gymId }, member: { id: memberId }, user: { id: userId, role: "GYM_MEMBER" }, params: { id: "dddddddddddddddddddddddd" }, body: {} }, res, (error) => { throw error; });
  assert.deepEqual(query.where, { id: "dddddddddddddddddddddddd", gymId, memberId, status: "approved" });
  assert.equal(res.statusCode, 409);
});
