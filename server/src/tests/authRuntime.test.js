const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const { login, logout, getMe } = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");
const {
  resolveTenant,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");
const { createResponse, stubMethod } = require("./runtimeTestUtils");

const owner = {
  id: "aaaaaaaaaaaaaaaaaaaaaaaa",
  gymId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  name: "Test Owner",
  email: "owner@example.test",
  role: "GYM_OWNER",
  status: "active",
};

test("login verifies bcrypt and preserves the HttpOnly-cookie response contract", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "runtime-test-secret";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const password = "runtime-test-password";
  const passwordHash = await bcrypt.hash(password, 4);
  let updateArgs;
  stubMethod(t, prisma.user, "findUnique", async (args) => {
    assert.deepEqual(args.where.gymId_email, {
      gymId: owner.gymId,
      email: owner.email,
    });
    return { ...owner, passwordHash };
  });
  stubMethod(t, prisma.user, "update", async (args) => {
    updateArgs = args;
    return {};
  });

  const res = createResponse();
  await login(
    { body: { email: " OWNER@example.test ", password }, gym: { id: owner.gymId } },
    res,
    (error) => {
      throw error;
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user.id, owner.id);
  assert.equal("passwordHash" in res.body.user, false);
  assert.equal(res.cookieValue.name, "accessToken");
  assert.equal(res.cookieValue.options.httpOnly, true);
  assert.deepEqual(updateArgs.where.gymId_id, {
    gymId: owner.gymId,
    id: owner.id,
  });
  const claims = jwt.verify(res.cookieValue.value, process.env.JWT_SECRET);
  assert.equal(claims.userId, owner.id);
  assert.equal(claims.gymId, owner.gymId);
  assert.equal(typeof claims.iat, "number");
  assert.equal(typeof claims.exp, "number");
});

test("login rejects a bad password without updating the account", async (t) => {
  const passwordHash = await bcrypt.hash("different-test-password", 4);
  let updateCalled = false;
  stubMethod(t, prisma.user, "findUnique", async () => ({
    ...owner,
    passwordHash,
  }));
  stubMethod(t, prisma.user, "update", async () => {
    updateCalled = true;
  });

  const res = createResponse();
  await login(
    { body: { email: owner.email, password: "wrong-test-password" }, gym: { id: owner.gymId } },
    res,
    (error) => {
      throw error;
    }
  );

  assert.equal(res.statusCode, 401);
  assert.equal(updateCalled, false);
  assert.equal(res.cookieValue, undefined);
});

test("protect validates tenant-bound JWTs and forwards database errors", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "runtime-test-secret";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  let query;
  let databaseError = null;
  stubMethod(t, prisma.user, "findUnique", async (args) => {
    query = args;
    if (databaseError) throw databaseError;
    return { ...owner, permissions: [] };
  });

  const token = jwt.sign(
    { userId: owner.id, gymId: owner.gymId },
    process.env.JWT_SECRET,
    { expiresIn: "1m" }
  );
  const req = { cookies: { accessToken: token } };
  const nextCalls = [];
  await protect(req, createResponse(), (error) => nextCalls.push(error));

  assert.deepEqual(query.where.gymId_id, {
    gymId: owner.gymId,
    id: owner.id,
  });
  assert.equal(req.user.id, owner.id);
  assert.equal("passwordHash" in req.user, false);
  assert.deepEqual(nextCalls, [undefined]);

  databaseError = Object.assign(new Error("not for response"), { code: "P1001" });
  const forwarded = [];
  await protect(req, createResponse(), (error) => forwarded.push(error));
  assert.equal(forwarded[0], databaseError);
});

test("protect rejects expired tokens and tenant mismatch is forbidden", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "runtime-test-secret";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const expired = jwt.sign(
    { userId: owner.id, gymId: owner.gymId },
    process.env.JWT_SECRET,
    { expiresIn: "-1s" }
  );
  const res = createResponse();
  let nextCalled = false;
  await protect(
    { cookies: { accessToken: expired } },
    res,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);

  const tenantResponse = createResponse();
  let tenantNextCalled = false;
  verifyUserTenant(
    { user: { gymId: owner.gymId }, gym: { id: "cccccccccccccccccccccccc" } },
    tenantResponse,
    () => {
      tenantNextCalled = true;
    }
  );
  assert.equal(tenantResponse.statusCode, 403);
  assert.equal(tenantNextCalled, false);
});

test("protect invalidates an existing gym JWT after password recovery", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "runtime-test-secret";
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; });
  const token = jwt.sign({ userId: owner.id, gymId: owner.gymId, iat: Math.floor(Date.now() / 1000) - 120 }, process.env.JWT_SECRET, { expiresIn: "5m" });
  stubMethod(t, prisma.user, "findUnique", async () => ({ ...owner, status: "active", passwordChangedAt: new Date(Date.now() - 60_000) }));
  const res = createResponse();
  let nextCalled = false;
  await protect({ cookies: { accessToken: token } }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("tenant resolution keeps the development slug header and legacy gym identifier", async (t) => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  const slug = `runtime-${Date.now()}`;
  stubMethod(t, prisma.gym, "findUnique", async (args) => {
    assert.equal(args.where.slug, slug);
    return {
      id: owner.gymId,
      gymName: "Test Gym",
      slug,
      status: "active",
      timezone: "Asia/Kolkata",
    };
  });

  const req = { headers: { "x-tenant-slug": slug.toUpperCase() }, hostname: "localhost" };
  let nextCalled = false;
  await resolveTenant(req, createResponse(), (error) => {
    if (error) throw error;
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.gym.id, owner.gymId);
  assert.equal(req.gym._id, owner.gymId);
});

test("logout clears the existing cookie and /auth/me preserves its response shape", () => {
  const res = createResponse();
  logout({}, res);
  assert.equal(res.clearedCookie.name, "accessToken");

  const meResponse = createResponse();
  getMe({ user: owner }, meResponse);
  assert.deepEqual(meResponse.body, {
    success: true,
    user: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
      role: owner.role,
      permissions: [],
      gymId: owner.gymId,
    },
  });
});
