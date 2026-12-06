const assert = require("node:assert/strict");
const test = require("node:test");
const { createResponse } = require("../tests/runtimeTestUtils");
const saasBillingRoutes = require("./saasBillingRoutes");

test("all SaaS billing endpoints are registered behind the owner guard", () => {
  const ownerGuard = saasBillingRoutes.stack.find(
    (layer) => layer.handle.name === "requireGymOwner"
  );
  assert.ok(ownerGuard, "billing routes must require the gym owner");

  const response = createResponse();
  let nextCalled = false;
  ownerGuard.handle(
    { user: { role: "GYM_STAFF" } },
    response,
    () => { nextCalled = true; }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);

  const ownerResponse = createResponse();
  ownerGuard.handle(
    { user: { role: "GYM_OWNER" } },
    ownerResponse,
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);

  const endpoints = saasBillingRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => `${Object.keys(layer.route.methods)[0]} ${layer.route.path}`);
  assert.deepEqual(endpoints, [
    "get /subscription",
    "get /communications",
    "get /invoices/:id.pdf",
    "post /subscription/checkout",
    "post /subscription/verify",
    "post /subscription/cancel",
  ]);
});
