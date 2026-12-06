const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { getRequestHostname, resolveTenant } = require("./tenantMiddleware");
const { createDomainVerificationToken } = require("../utils/domainVerificationToken");

test("hostname parser strips ports and rejects malformed authorities", () => {
  assert.equal(getRequestHostname({ headers: { host: "PowerFitness.BMW-GYM.com:5173" } }), "powerfitness.bmw-gym.com");
  assert.equal(getRequestHostname({ headers: { host: "host.example,evil.example" } }), null);
});

test("production trusts the forwarded hostname only with the configured edge token", (t) => {
  const before = { nodeEnv: process.env.NODE_ENV, edgeToken: process.env.EDGE_ROUTER_TOKEN };
  process.env.NODE_ENV = "production";
  process.env.EDGE_ROUTER_TOKEN = "edge-router-test-secret-with-32-characters";
  t.after(() => {
    before.nodeEnv === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = before.nodeEnv;
    before.edgeToken === undefined ? delete process.env.EDGE_ROUTER_TOKEN : process.env.EDGE_ROUTER_TOKEN = before.edgeToken;
  });
  assert.equal(getRequestHostname({ headers: { host: "fitness-sphere.onrender.com", "x-fs-original-host": "gym.example.com", "x-fs-edge-token": "edge-router-test-secret-with-32-characters" } }), "gym.example.com");
  assert.equal(getRequestHostname({ headers: { host: "fitness-sphere.onrender.com", "x-fs-original-host": "gym.example.com", "x-fs-edge-token": "wrong-token" } }), "fitness-sphere.onrender.com");
});

test("production tenant resolution requires the verified exact hostname mapping", async (t) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => previous === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = previous);
  stubMethod(t, prisma.gymDomain, "findUnique", async (args) => {
    assert.deepEqual(args.where, { hostname: "gym.example.com" });
    return { hostname: "gym.example.com", status: "active", verifiedAt: new Date(), activatedAt: new Date(), gym: { id: "a".repeat(24), gymName: "Gym", slug: "gym", status: "active" } };
  });
  const req = { headers: { host: "gym.example.com" } };
  let nextCalled = false;
  await resolveTenant(req, createResponse(), (error) => { assert.equal(error, undefined); nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.gym.id, "a".repeat(24));
});

test("signed deployment probe may resolve a pending domain without activating it", async (t) => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.JWT_SECRET;
  process.env.NODE_ENV = "production";
  process.env.JWT_SECRET = "deployment-test-secret-with-at-least-32-characters";
  t.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  });
  stubMethod(t, prisma.gymDomain, "findUnique", async () => ({ hostname: "gym.example.com", status: "pending_verification", verifiedAt: null, activatedAt: null, gym: { id: "a".repeat(24), gymName: "Gym", slug: "gym", status: "active" } }));
  const req = { headers: { host: "gym.example.com", "x-fs-domain-verification": createDomainVerificationToken("gym.example.com", "gym") } };
  let resolved;
  await resolveTenant(req, createResponse(), (error) => { assert.equal(error, undefined); resolved = true; });
  assert.equal(resolved, true);
  assert.equal(req.gym.slug, "gym");
});

test("production tenant resolution rejects pending domain mappings", async (t) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => previous === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = previous);
  stubMethod(t, prisma.gymDomain, "findUnique", async () => ({ status: "reserved", verifiedAt: null, gym: { id: "a".repeat(24) } }));
  const res = createResponse();
  await resolveTenant({ headers: { host: "gym.example.com" } }, res, (error) => { if (error) throw error; });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, "DOMAIN_NOT_ACTIVE");
});
