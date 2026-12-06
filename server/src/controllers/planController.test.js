const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { createPlan, deactivatePlan, getPlan, listPlans, updatePlan } = require("./planController");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const otherGymId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const planId = "cccccccccccccccccccccccc";
const validBody = { name: "Quarterly", description: "Full access", type: "quarterly", durationValue: 3, durationUnit: "months", price: 1200, benefits: ["Pool", "Classes"] };
const row = (overrides = {}) => ({ id: planId, gymId, ...validBody, status: "active", createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T00:00:00Z"), ...overrides });

test("create plan validates payload and always takes tenant ID from resolved gym", async (t) => {
  let data;
  stubMethod(t, prisma.membershipPlan, "create", async (args) => { data = args.data; return row(data); });
  const res = createResponse();
  await createPlan({ gym: { id: gymId }, body: { ...validBody, gymId: otherGymId, isPublic: false } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 201);
  assert.equal(data.gymId, gymId);
  assert.equal(data.isPublic, true);
  assert.match(data.id, /^[0-9a-f]{24}$/);
  assert.equal(res.body.plan.price, 1200);
});

test("create plan rejects invalid standard duration and malformed inputs without writing", async (t) => {
  let writes = 0;
  stubMethod(t, prisma.membershipPlan, "create", async () => { writes += 1; });
  const res = createResponse();
  await createPlan({ gym: { id: gymId }, body: { ...validBody, durationValue: 2, name: "Q" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(writes, 0);
});

test("list plans filters and paginates strictly inside the resolved gym", async (t) => {
  let query;
  let countQuery;
  stubMethod(t, prisma.membershipPlan, "findMany", async (args) => { query = args; return [row()]; });
  stubMethod(t, prisma.membershipPlan, "count", async (args) => { countQuery = args; return 21; });
  const res = createResponse();
  await listPlans({ gym: { id: gymId }, query: { page: "2", limit: "10", status: "active", search: "quarter" } }, res, (error) => { throw error; });
  assert.equal(query.where.gymId, gymId);
  assert.equal(query.where.status, "active");
  assert.equal(query.skip, 10);
  assert.equal(query.take, 10);
  assert.deepEqual(countQuery.where, query.where);
  assert.equal(res.body.pages, 3);
});

test("get plan conceals plans belonging to another gym", async (t) => {
  let query;
  stubMethod(t, prisma.membershipPlan, "findFirst", async (args) => { query = args; return null; });
  const res = createResponse();
  await getPlan({ gym: { id: otherGymId }, params: { id: planId } }, res, (error) => { throw error; });
  assert.equal(query.where.gymId, otherGymId);
  assert.equal(res.statusCode, 404);
});

test("update validates the complete effective duration and scopes reads/writes to gym", async (t) => {
  let lookup;
  let update;
  stubMethod(t, prisma.membershipPlan, "findFirst", async (args) => { lookup = args; return row(); });
  stubMethod(t, prisma.membershipPlan, "update", async (args) => { update = args; return row(args.data); });
  const res = createResponse();
  await updatePlan({ gym: { id: gymId }, params: { id: planId }, body: { type: "yearly", durationValue: 3 } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(update, undefined);
  assert.equal(lookup.where.gymId, gymId);
});

test("update saves valid changes using the composite tenant key", async (t) => {
  let update;
  stubMethod(t, prisma.membershipPlan, "findFirst", async () => row());
  stubMethod(t, prisma.membershipPlan, "update", async (args) => { update = args; return row(args.data); });
  const res = createResponse();
  await updatePlan({ gym: { id: gymId }, params: { id: planId }, body: { price: 1300, isPublic: false } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(update.where, { gymId_id: { gymId, id: planId } });
  assert.equal(update.data.price, 1300);
  assert.equal(update.data.isPublic, undefined);
});

test("deactivate is a tenant-scoped soft status change", async (t) => {
  let args;
  stubMethod(t, prisma.membershipPlan, "updateMany", async (value) => { args = value; return { count: 1 }; });
  const res = createResponse();
  await deactivatePlan({ gym: { id: gymId }, params: { id: planId } }, res, (error) => { throw error; });
  assert.deepEqual(args, { where: { id: planId, gymId }, data: { status: "inactive" } });
  assert.equal(res.statusCode, 200);
});
