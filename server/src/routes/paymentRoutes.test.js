const assert = require("node:assert/strict");
const test = require("node:test");
const PERMISSIONS = require("../config/permissions");
const { createResponse } = require("../tests/runtimeTestUtils");
const paymentRoutes = require("./paymentRoutes");

test("payment listing route is registered and requires payments:view for staff", () => {
  const layer = paymentRoutes.stack.find(
    (item) => item.route?.path === "/" && item.route.methods.get
  );
  assert.ok(layer, "GET /payments should be registered");

  const response = createResponse();
  let handlerCalled = false;
  layer.route.stack[0].handle(
    { user: { role: "GYM_STAFF", permissions: [] } },
    response,
    () => { handlerCalled = true; }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(handlerCalled, false);

  let ownerAuthorized = false;
  layer.route.stack[0].handle(
    { user: { role: "GYM_OWNER", permissions: [] } },
    createResponse(),
    () => { ownerAuthorized = true; }
  );
  assert.equal(ownerAuthorized, true);

  assert.equal(PERMISSIONS.PAYMENTS_VIEW, "payments:view");
});

test("Batch 5 keeps member self-service and gym-admin payment routes separate", () => {
  const paths = paymentRoutes.stack
    .map((item) => item.route?.path)
    .filter(Boolean);
  assert.ok(paths.includes("/member/create-order"));
  assert.ok(paths.includes("/member/verify"));
  assert.ok(paths.includes("/member"));
  assert.ok(paths.includes("/offline"));
  assert.ok(paths.includes("/:id/approve-offline"));
  assert.ok(paths.includes("/:id/refund"));
  assert.ok(paths.includes("/account/request"));
});
