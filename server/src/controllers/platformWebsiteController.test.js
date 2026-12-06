const assert = require("node:assert/strict");
const test = require("node:test");
const dns = require("node:dns/promises");
const https = require("node:https");
const { EventEmitter } = require("node:events");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { getPlatformWebsites, updateGymPlanVisibility, verifyGymWebsiteDeployment } = require("./platformWebsiteController");
const { loadSelectedPlatformGym } = require("../middleware/platformGymMiddleware");

const gymA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const planA = "cccccccccccccccccccccccc";

test("platform website overview reports saved states without claiming unverified sites are live", async (t) => {
  stubMethod(t, prisma.gym, "findMany", async () => [
    { id: gymA, gymName: "Gym A", slug: "gym-a", status: "active", websiteDraft: null, websitePublishedAt: new Date(), websiteSettings: {}, domains: [{ hostname: "gym-a.example.test", status: "reserved", verifiedAt: null, activatedAt: null }] },
    { id: "bbbbbbbbbbbbbbbbbbbbbbbb", gymName: "Gym B", slug: "gym-b", status: "suspended", websiteDraft: null, websitePublishedAt: null, websiteSettings: {}, domains: [] },
  ]);
  stubMethod(t, prisma.gym, "count", async () => 2);
  const res = createResponse();
  await getPlatformWebsites({}, res, (error) => { throw error; });
  assert.equal(res.body.websites[0].websiteStatus, "deployment_pending");
  assert.equal(res.body.websites[1].websiteStatus, "suspended");
  assert.equal(res.body.websites.some((website) => website.websiteStatus === "live"), false);
});

test("platform studio resolves the gym only from the selected path ID", async (t) => {
  let query;
  stubMethod(t, prisma.gym, "findUnique", async (args) => { query = args; return { id: gymA, gymName: "Gym A", slug: "gym-a", status: "active" }; });
  const req = { params: { gymId: gymA }, body: { gymId: "bbbbbbbbbbbbbbbbbbbbbbbb" } };
  let continued = false;
  await loadSelectedPlatformGym(req, createResponse(), (error) => { if (error) throw error; continued = true; });
  assert.equal(continued, true);
  assert.deepEqual(query.where, { id: gymA });
  assert.equal(req.gym.id, gymA);
});

test("platform plan visibility update scopes the plan and records the acting admin", async (t) => {
  let updateArgs;
  let auditArgs;
  stubMethod(t, prisma.membershipPlan, "findFirst", async (args) => { assert.deepEqual(args.where, { gymId: gymA, id: planA }); return { id: planA, name: "Monthly", isPublic: false }; });
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    membershipPlan: { update: async (args) => { updateArgs = args; return { id: planA, name: "Monthly", status: "active", isPublic: true }; } },
    platformAuditLog: { create: async (args) => { auditArgs = args; } },
  }));
  const res = createResponse();
  await updateGymPlanVisibility({ gym: { id: gymA }, platformAdmin: { id: "dddddddddddddddddddddddd" }, params: { planId: planA }, body: { isPublic: true, gymId: "bbbbbbbbbbbbbbbbbbbbbbbb" } }, res, (error) => { throw error; });
  assert.deepEqual(updateArgs.where, { gymId_id: { gymId: gymA, id: planA } });
  assert.equal(updateArgs.data.isPublic, true);
  assert.equal(auditArgs.data.platformAdminId, "dddddddddddddddddddddddd");
  assert.equal(auditArgs.data.entityId, planA);
  assert.equal(res.statusCode, 200);
});

test("platform deployment check reports live only after HTTPS returns the selected gym slug", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "deployment-test-secret-with-at-least-32-characters";
  t.after(() => previousSecret === undefined ? delete process.env.JWT_SECRET : process.env.JWT_SECRET = previousSecret);
  stubMethod(t, dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  stubMethod(t, prisma.gym, "findUnique", async (args) => { assert.deepEqual(args.where, { id: gymA }); return { id: gymA, slug: "gym-a", status: "active", websitePublishedAt: new Date() }; });
  stubMethod(t, prisma.gymDomain, "findFirst", async (args) => { assert.equal(args.where.gymId, gymA); return { hostname: "gym-a.example.test", status: "active", verifiedAt: new Date(), activatedAt: new Date() }; });
  stubMethod(t, https, "request", (url, _options, callback) => {
    assert.equal(url.hostname, "gym-a.example.test");
    const request = new EventEmitter();
    request.destroy = (error) => request.emit("error", error);
    request.end = () => {
      const response = new EventEmitter(); response.statusCode = 200;
      process.nextTick(() => { callback(response); response.emit("data", Buffer.from(JSON.stringify({ success: true, gym: { slug: "gym-a" } }))); response.emit("end"); });
    };
    return request;
  });
  const res = createResponse();
  await verifyGymWebsiteDeployment({ gym: { id: gymA }, params: { gymId: gymA } }, res, (error) => { throw error; });
  assert.equal(res.body.status, "live");
  assert.equal(res.body.deployment.correctGymContent, true);
});

