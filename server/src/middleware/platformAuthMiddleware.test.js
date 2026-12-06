const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { protectPlatformAdmin } = require("./platformAuthMiddleware");

const secret = "platform-auth-middleware-test-secret";

test("platform guard rejects missing cookies and ordinary gym JWTs", async () => {
  const missing = createResponse();
  await protectPlatformAdmin({ cookies: {} }, missing, (error) => { throw error; });
  assert.equal(missing.statusCode, 401);
  const gymToken = jwt.sign({ userId: "gym-user", gymId: "gym-id" }, secret);
  const gymSession = createResponse();
  await protectPlatformAdmin({ cookies: { platformAccessToken: gymToken } }, gymSession, (error) => { throw error; });
  assert.equal(gymSession.statusCode, 401);
});

test("platform guard requires an active platform admin and loads current account state", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const token = jwt.sign({ type: "platform_admin", platformAdminId: "aaaaaaaaaaaaaaaaaaaaaaaa" }, secret);
  let query;
  stubMethod(t, prisma.platformAdmin, "findUnique", async (args) => { query = args; return { id: "aaaaaaaaaaaaaaaaaaaaaaaa", name: "Admin", email: "admin@example.test", isActive: true }; });
  let continued = false;
  const req = { cookies: { platformAccessToken: token } };
  await protectPlatformAdmin(req, createResponse(), (error) => { if (error) throw error; continued = true; });
  assert.deepEqual(query.where, { id: "aaaaaaaaaaaaaaaaaaaaaaaa" });
  assert.deepEqual(query.select, { id: true, name: true, email: true, isActive: true, passwordChangedAt: true });
  assert.equal(continued, true);
  assert.equal(req.platformAdmin.email, "admin@example.test");
});

test("platform guard rejects deactivated administrators", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const token = jwt.sign({ type: "platform_admin", platformAdminId: "aaaaaaaaaaaaaaaaaaaaaaaa" }, secret);
  stubMethod(t, prisma.platformAdmin, "findUnique", async () => ({ isActive: false }));
  const res = createResponse();
  await protectPlatformAdmin({ cookies: { platformAccessToken: token } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 401);
});

test("platform guard invalidates an existing admin JWT after password recovery", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const token = jwt.sign({ type: "platform_admin", platformAdminId: "aaaaaaaaaaaaaaaaaaaaaaaa", iat: Math.floor(Date.now() / 1000) - 120 }, secret, { expiresIn: "5m" });
  stubMethod(t, prisma.platformAdmin, "findUnique", async () => ({ id: "aaaaaaaaaaaaaaaaaaaaaaaa", name: "Admin", email: "admin@example.test", isActive: true, passwordChangedAt: new Date(Date.now() - 60_000) }));
  const res = createResponse();
  let nextCalled = false;
  await protectPlatformAdmin({ cookies: { platformAccessToken: token } }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("platform guard remains available while the password-session migration is pending", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const token = jwt.sign({ type: "platform_admin", platformAdminId: "aaaaaaaaaaaaaaaaaaaaaaaa" }, secret);
  let attempt = 0;
  stubMethod(t, prisma.platformAdmin, "findUnique", async (args) => {
    attempt += 1;
    if (attempt === 1) {
      assert.equal(args.select.passwordChangedAt, true);
      throw Object.assign(new Error("Missing passwordChangedAt column"), { code: "P2022" });
    }
    assert.equal(args.select.passwordChangedAt, undefined);
    return { id: "aaaaaaaaaaaaaaaaaaaaaaaa", name: "Admin", email: "admin@example.test", isActive: true };
  });
  let continued = false;
  await protectPlatformAdmin({ cookies: { platformAccessToken: token } }, createResponse(), (error) => { if (error) throw error; continued = true; });
  assert.equal(continued, true);
  assert.equal(attempt, 2);
});
