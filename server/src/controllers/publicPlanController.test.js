const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { listPublicPlans } = require("./publicPlanController");

test("public plans expose active records for only the resolved gym", async (t) => {
  let query;
  stubMethod(t, prisma.membershipPlan, "findMany", async (args) => { query = args; return [{ id: "plan", name: "Monthly", price: "999.00", benefits: [] }]; });
  const res = createResponse();
  await listPublicPlans({ gym: { id: "gym-a", gymName: "Gym A" } }, res, (error) => { throw error; });
  assert.deepEqual(query.where, { gymId: "gym-a", status: "active", isPublic: true });
  assert.equal("status" in query.select, false);
  assert.equal("gymId" in query.select, false);
  assert.equal(res.body.gym.name, "Gym A");
  assert.equal(res.body.plans[0].price, 999);
});
