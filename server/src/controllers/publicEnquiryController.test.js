const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { createPublicEnquiry } = require("./enquiryController");

test("public enquiry is assigned to the resolved gym and only accepts its active plan", async (t) => {
  const gymId = "a".repeat(24);
  const planId = "b".repeat(24);
  stubMethod(t, prisma.membershipPlan, "findFirst", async (args) => {
    assert.deepEqual(args.where, { id: planId, gymId, status: "active", isPublic: true });
    return { id: planId };
  });
  stubMethod(t, prisma.enquiry, "create", async ({ data }) => {
    assert.equal(data.gymId, gymId);
    assert.equal(data.source, "website");
    assert.equal(data.interestedPlanId, planId);
    return { id: data.id };
  });
  const res = createResponse();
  await createPublicEnquiry({ gym: { id: gymId }, body: { name: "Visitor", phone: "12345678901", interestedPlanId: planId } }, res, (error) => { if (error) throw error; });
  assert.equal(res.statusCode, 201);
});

test("public enquiry rejects a plan belonging to another gym", async (t) => {
  stubMethod(t, prisma.membershipPlan, "findFirst", async () => null);
  const res = createResponse();
  await createPublicEnquiry({ gym: { id: "a".repeat(24) }, body: { name: "Visitor", phone: "12345678901", interestedPlanId: "b".repeat(24) } }, res, (error) => { if (error) throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});
