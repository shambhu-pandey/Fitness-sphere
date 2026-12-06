const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const emailService = require("../services/emailService");
const { listGymApplications, registerPlatformGymOwner, reviewGymApplication, submitGymApplication } = require("./gymApplicationController");

const payload = {
  gymName: "Power Fitness", email: "GYM@example.test", phone: "1234567890",
  ownerName: "Gym Owner", ownerEmail: "OWNER@example.test", ownerPhone: "9876543210",
  address: { city: "Sasaram", state: "Bihar" },
};

test("application submission validates input and stores normalized contact fields", async (t) => {
  let created;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({ gymApplication: prisma.gymApplication }));
  stubMethod(t, prisma.gymApplication, "findFirst", async () => null);
  stubMethod(t, prisma.gymApplication, "create", async ({ data, select }) => { created = { data, select }; return { id: data.id, gymName: data.gymName, status: data.status || "submitted" }; });
  const res = createResponse();
  await submitGymApplication({ body: payload }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 201);
  assert.equal(created.data.email, "gym@example.test");
  assert.equal(created.data.ownerEmail, "owner@example.test");
  assert.equal(created.data.address.country, "India");
  assert.equal(created.select.id, true);
  const invalid = createResponse();
  await submitGymApplication({ body: { ...payload, ownerEmail: "bad" } }, invalid, (error) => { throw error; });
  assert.equal(invalid.statusCode, 400);
});

test("duplicate active application submissions return a conflict without creating another row", async (t) => {
  let createCalled = false;
  stubMethod(t, prisma, "$transaction", async (callback) => callback({ gymApplication: prisma.gymApplication }));
  stubMethod(t, prisma.gymApplication, "findFirst", async (args) => {
    assert.equal(args.where.ownerEmail, "owner@example.test");
    return { id: "a".repeat(24), status: "submitted" };
  });
  stubMethod(t, prisma.gymApplication, "create", async () => { createCalled = true; });
  const res = createResponse();
  await submitGymApplication({ body: payload }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "APPLICATION_ALREADY_EXISTS");
  assert.equal(createCalled, false);
});

test("platform review scopes an existing application and records reviewer and decision", async (t) => {
  let update;
  stubMethod(t, prisma.gymApplication, "findUnique", async () => ({ id: "a".repeat(24) }));
  stubMethod(t, prisma.gymApplication, "update", async (args) => { update = args; return { id: args.where.id, ...args.data }; });
  stubMethod(t, prisma, "$transaction", async (callback) => callback({ gymApplication: prisma.gymApplication, platformAuditLog: { create: async ({ data }) => data } }));
  const res = createResponse();
  await reviewGymApplication({ params: { id: "a".repeat(24) }, body: { status: "approved" }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.equal(update.data.status, "approved");
  assert.equal(update.data.reviewedBy, "b".repeat(24));
  const missing = createResponse();
  stubMethod(t, prisma.gymApplication, "findUnique", async () => null);
  await reviewGymApplication({ params: { id: "c".repeat(24) }, body: { status: "approved" }, platformAdmin: { id: "b".repeat(24) } }, missing, (error) => { throw error; });
  assert.equal(missing.statusCode, 404);
});

test("platform application listing validates status and applies a bounded ordered query", async (t) => {
  let query;
  stubMethod(t, prisma.gymApplication, "findMany", async (args) => { query = args; return []; });
  const res = createResponse();
  await listGymApplications({ query: { status: "submitted" } }, res, (error) => { throw error; });
  assert.equal(query.where.status, "submitted");
  assert.equal(query.take, 100);
  const invalid = createResponse();
  await listGymApplications({ query: { status: "all" } }, invalid, (error) => { throw error; });
  assert.equal(invalid.statusCode, 400);
});

test("direct platform gym-owner registration validates required onboarding data before database access", async () => {
  const res = createResponse();
  await registerPlatformGymOwner({ body: { gymName: "Incomplete", planCode: "starter" }, platformAdmin: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /gym, owner, address/i);
  assert.ok(res.body.errors.ownerEmail);
  assert.ok(res.body.errors.city || res.body.errors.address);
});

test("direct platform registration sends an accepted setup email before writing any owner or gym records", async (t) => {
  let writes = 0;
  stubMethod(t, emailService, "sendEmailSetupTest", async (recipient) => {
    assert.equal(recipient, "admin@example.test");
    throw Object.assign(new Error("Email delivery is not configured."), { status: 503, code: "EMAIL_NOT_CONFIGURED" });
  });
  stubMethod(t, prisma, "$transaction", async () => { writes += 1; });
  const errors = [];
  await registerPlatformGymOwner({ body: { ...payload, planCode: "starter" }, platformAdmin: { id: "b".repeat(24), email: "admin@example.test" } }, createResponse(), (error) => errors.push(error));
  assert.equal(errors[0].code, "EMAIL_NOT_CONFIGURED");
  assert.equal(writes, 0);
});
