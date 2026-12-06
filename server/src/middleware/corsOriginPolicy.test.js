const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { stubMethod } = require("../tests/runtimeTestUtils");
const { corsOriginAllowed } = require("./corsOriginPolicy");

test("CORS permits only configured origins and verified active tenant domains", async (t) => {
  const before = { nodeEnv: process.env.NODE_ENV, clientUrl: process.env.CLIENT_URL, clientUrls: process.env.CLIENT_URLS };
  process.env.NODE_ENV = "production";
  process.env.CLIENT_URL = "https://admin.example.test";
  process.env.CLIENT_URLS = "https://app.example.test";
  t.after(() => {
    before.nodeEnv === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = before.nodeEnv;
    before.clientUrl === undefined ? delete process.env.CLIENT_URL : process.env.CLIENT_URL = before.clientUrl;
    before.clientUrls === undefined ? delete process.env.CLIENT_URLS : process.env.CLIENT_URLS = before.clientUrls;
  });
  assert.equal(await corsOriginAllowed("https://admin.example.test"), true);
  assert.equal(await corsOriginAllowed("https://app.example.test"), true);
  assert.equal(await corsOriginAllowed("http://localhost:5173"), false);
  assert.equal(await corsOriginAllowed("https://admin.example.test.evil"), false);
  assert.equal(await corsOriginAllowed("http://gym.example.test"), false);
  let query;
  stubMethod(t, prisma.gymDomain, "findUnique", async (args) => {
    query = args;
    return { status: "active", verifiedAt: new Date(), activatedAt: new Date() };
  });
  assert.equal(await corsOriginAllowed("https://gym.example.test"), true);
  assert.deepEqual(query.where, { hostname: "gym.example.test" });
});

test("an unverified tenant hostname is not a CORS origin", async (t) => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => before === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = before);
  stubMethod(t, prisma.gymDomain, "findUnique", async () => ({ status: "pending_verification", verifiedAt: null, activatedAt: null }));
  assert.equal(await corsOriginAllowed("https://pending.example.test"), false);
});
