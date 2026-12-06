const assert = require("node:assert/strict");
const test = require("node:test");
const PERMISSIONS = require("../config/permissions");
const { createResponse } = require("../tests/runtimeTestUtils");
const reportRoutes = require("./reportRoutes");

test("report overview requires reports:view for staff", () => {
  const layer = reportRoutes.stack.find(
    (item) => item.route?.path === "/overview" && item.route.methods.get
  );
  assert.ok(layer, "GET /reports/overview should be registered");

  const response = createResponse();
  let handlerCalled = false;
  layer.route.stack[0].handle(
    { user: { role: "GYM_STAFF", permissions: [] } },
    response,
    () => { handlerCalled = true; }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(handlerCalled, false);
  assert.equal(PERMISSIONS.REPORTS_VIEW, "reports:view");
});
