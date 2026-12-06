const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { registerCustomDomain, verifyGymDomain } = require("./platformDomainController");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const adminId = "bbbbbbbbbbbbbbbbbbbbbbbb";

test("custom domain validation rejects invalid hosts before database or provider access", async () => {
  const response = createResponse();
  await registerCustomDomain({ body: { hostname: "127.0.0.1" }, gym: { id: gymId }, platformAdmin: { id: adminId } }, response, (error) => { throw error; });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, "INVALID_HOSTNAME");
});

test("platform subdomains cannot be registered as customer custom domains", async (t) => {
  const original = process.env.BASE_DOMAIN;
  process.env.BASE_DOMAIN = "fitness.example.test";
  t.after(() => original === undefined ? delete process.env.BASE_DOMAIN : process.env.BASE_DOMAIN = original);
  const response = createResponse();
  await registerCustomDomain({ body: { hostname: "gym.fitness.example.test" }, gym: { id: gymId }, platformAdmin: { id: adminId } }, response, (error) => { throw error; });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, "PLATFORM_DOMAIN_MANAGED");
});

test("domain re-verification requires the selected gym to own that exact domain", async (t) => {
  let query;
  stubMethod(t, prisma.gymDomain, "findFirst", async (args) => { query = args; return null; });
  const response = createResponse();
  await verifyGymDomain({ params: { domainId: "cccccccccccccccccccccccc" }, gym: { id: gymId, slug: "gym" } }, response, (error) => { throw error; });
  assert.deepEqual(query.where, { id: "cccccccccccccccccccccccc", gymId });
  assert.equal(response.statusCode, 404);
  assert.equal(response.body.code, "DOMAIN_NOT_FOUND");
});
