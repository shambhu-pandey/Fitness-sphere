const assert = require("node:assert/strict");
const test = require("node:test");
const { requireFilePermission } = require("./fileController");
const { createResponse } = require("../tests/runtimeTestUtils");

test("file category permissions preserve RBAC for staff and owners", () => {
  const staffResponse = createResponse();
  let staffNext = false;
  requireFilePermission("write")(
    { params: { category: "documents" }, user: { role: "GYM_STAFF", permissions: [] } },
    staffResponse,
    () => { staffNext = true; }
  );
  assert.equal(staffResponse.statusCode, 403);
  assert.equal(staffNext, false);

  const allowedResponse = createResponse();
  let ownerNext = false;
  requireFilePermission("write")(
    { params: { category: "documents" }, user: { role: "GYM_OWNER", permissions: [] } },
    allowedResponse,
    () => { ownerNext = true; }
  );
  assert.equal(allowedResponse.statusCode, 200);
  assert.equal(ownerNext, true);
});

test("file permissions reject unsupported categories", () => {
  const response = createResponse();
  let nextCalled = false;
  requireFilePermission("read")(
    { params: { category: "unknown" }, user: { role: "GYM_OWNER", permissions: [] } },
    response,
    () => { nextCalled = true; }
  );
  assert.equal(response.statusCode, 404);
  assert.equal(nextCalled, false);
});
