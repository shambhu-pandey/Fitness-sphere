const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { protectMemberPortal } = require("./memberPortalAuthMiddleware");

const secret = "member-portal-auth-test-secret";
const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const userId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const memberId = "cccccccccccccccccccccccc";

test("member portal guard rejects missing and staff sessions without database access", async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
  let lookups = 0;
  stubMethod(t, prisma.user, "findFirst", async () => { lookups += 1; return null; });
  stubMethod(t, prisma.member, "findFirst", async () => { lookups += 1; return null; });
  const missing = createResponse();
  await protectMemberPortal({ cookies: {}, gym: { id: gymId } }, missing, (error) => { throw error; });
  const staffToken = jwt.sign({ userId, gymId }, secret);
  const staff = createResponse();
  await protectMemberPortal({ cookies: { memberAccessToken: staffToken }, gym: { id: gymId } }, staff, (error) => { throw error; });
  assert.equal(missing.statusCode, 401);
  assert.equal(staff.statusCode, 401);
  assert.equal(lookups, 0);
});

test("member portal session is bound to resolved gym and loads only the active member profile", async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
  let userQuery;
  let memberQuery;
  stubMethod(t, prisma.user, "findFirst", async (query) => { userQuery = query; return { id: userId, gymId, name: "Member One", email: "member@example.test", role: "GYM_MEMBER", status: "active", passwordChangedAt: null }; });
  stubMethod(t, prisma.member, "findFirst", async (query) => { memberQuery = query; return { id: memberId, gymId, userId, status: "active" }; });
  const token = jwt.sign({ type: "member_portal", userId, gymId }, secret);
  const req = { cookies: { memberAccessToken: token }, gym: { id: gymId } };
  let continued = false;
  await protectMemberPortal(req, createResponse(), (error) => { if (error) throw error; continued = true; });
  assert.equal(continued, true);
  assert.deepEqual(userQuery.where, { id: userId, gymId, role: "GYM_MEMBER", status: "active" });
  assert.equal(memberQuery.where.gymId, gymId);
  assert.equal(memberQuery.where.status, "active");
  assert.equal(req.member.id, memberId);
  assert.equal(req.user.role, "GYM_MEMBER");
});

test("member portal guard rejects a token resolved for a different tenant before querying", async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret; });
  let queried = false;
  stubMethod(t, prisma.user, "findFirst", async () => { queried = true; return null; });
  stubMethod(t, prisma.member, "findFirst", async () => { queried = true; return null; });
  const token = jwt.sign({ type: "member_portal", userId, gymId }, secret);
  const res = createResponse();
  await protectMemberPortal({ cookies: { memberAccessToken: token }, gym: { id: "dddddddddddddddddddddddd" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 401);
  assert.equal(queried, false);
});
