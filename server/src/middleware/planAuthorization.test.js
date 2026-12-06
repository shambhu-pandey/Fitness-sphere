const assert = require("node:assert/strict");
const test = require("node:test");
const { requirePermission } = require("./permissionMiddleware");
const { verifyUserTenant } = require("./tenantMiddleware");
const { createResponse } = require("../tests/runtimeTestUtils");

test("plan management permission allows owners and explicitly authorized staff only", () => {
  const middleware = requirePermission("plans:manage");
  for (const user of [
    { role: "GYM_OWNER", permissions: [] },
    { role: "GYM_STAFF", permissions: ["plans:manage"] },
  ]) {
    let continued = false;
    middleware({ user }, createResponse(), () => { continued = true; });
    assert.equal(continued, true);
  }
  for (const user of [
    { role: "GYM_STAFF", permissions: ["plans:view"] },
    { role: "GYM_MEMBER", permissions: ["plans:manage"] },
  ]) {
    let continued = false;
    const res = createResponse();
    middleware({ user }, res, () => { continued = true; });
    assert.equal(continued, false);
    assert.equal(res.statusCode, 403);
  }
});

test("plan routes tenant guard rejects mismatched users before handlers", () => {
  const res = createResponse();
  let continued = false;
  verifyUserTenant({ user: { gymId: "other" }, gym: { id: "gym" } }, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 403);
});
