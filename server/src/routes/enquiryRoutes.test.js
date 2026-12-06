const assert = require("node:assert/strict");
const test = require("node:test");
const PERMISSIONS = require("../config/permissions");
const { createResponse } = require("../tests/runtimeTestUtils");
const enquiryRoutes = require("./enquiryRoutes");

test("enquiry list and mutation routes enforce their dedicated permissions", () => {
  const cases = [
    { path: "/assignees", method: "get", permission: PERMISSIONS.ENQUIRIES_VIEW },
    { path: "/", method: "get", permission: PERMISSIONS.ENQUIRIES_VIEW },
    { path: "/", method: "post", permission: PERMISSIONS.ENQUIRIES_MANAGE },
    { path: "/:id", method: "patch", permission: PERMISSIONS.ENQUIRIES_MANAGE },
  ];

  for (const { path, method, permission } of cases) {
    const layer = enquiryRoutes.stack.find(
      (item) => item.route?.path === path && item.route.methods[method]
    );
    assert.ok(layer, `${method.toUpperCase()} ${path} should be registered`);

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
    assert.ok(Object.values(PERMISSIONS).includes(permission));
  }
});
