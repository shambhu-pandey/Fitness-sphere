const assert = require("node:assert/strict");
const test = require("node:test");
const app = require("../app");

const listen = async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
};

test("liveness is dependency-free and CORS preflight is limited to configured development origin", async (t) => {
  const previous = process.env.NODE_ENV;
  const previousClientUrl = process.env.CLIENT_URL;
  process.env.NODE_ENV = "test";
  process.env.CLIENT_URL = "http://localhost:5173";
  t.after(() => previous === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = previous);
  t.after(() => previousClientUrl === undefined ? delete process.env.CLIENT_URL : process.env.CLIENT_URL = previousClientUrl);
  const base = await listen(t);
  const live = await fetch(`${base}/api/v1/health/live`);
  assert.equal(live.status, 200);
  assert.equal((await live.json()).status, "live");

  const allowed = await fetch(`${base}/api/v1/health/live`, {
    method: "OPTIONS",
    headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-request-id" },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");

  const denied = await fetch(`${base}/api/v1/health/live`, {
    method: "OPTIONS",
    headers: { Origin: "https://untrusted.example.test", "Access-Control-Request-Method": "GET" },
  });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});
