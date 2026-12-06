const assert = require("node:assert/strict");
const test = require("node:test");
const app = require("../app");

test("provisioning, resend, and application review APIs reject requests without platform authentication", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const [path, method] of [
    ["/api/v1/platform/applications", "GET"],
    ["/api/v1/platform/applications/direct-provision", "POST"],
    ["/api/v1/platform/applications/aaaaaaaaaaaaaaaaaaaaaaaa", "PATCH"],
    ["/api/v1/platform/applications/aaaaaaaaaaaaaaaaaaaaaaaa/provision", "POST"],
    ["/api/v1/platform/applications/aaaaaaaaaaaaaaaaaaaaaaaa/resend-invitation", "POST"],
    ["/api/v1/platform/control-center/websites/aaaaaaaaaaaaaaaaaaaaaaaa/domains", "POST"],
    ["/api/v1/platform/control-center/websites/aaaaaaaaaaaaaaaaaaaaaaaa/domains/bbbbbbbbbbbbbbbbbbbbbbbb/verify", "POST"],
  ]) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" });
    assert.equal(response.status, 401, `${method} ${path} must require platform admin auth`);
  }
});

test("owner invitation acceptance validates fields before database access", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/invitations/accept`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "short", password: "weak" }),
  });
  assert.equal(response.status, 400);
});
