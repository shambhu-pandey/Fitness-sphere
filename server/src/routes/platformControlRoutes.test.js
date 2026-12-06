const assert = require("node:assert/strict");
const express = require("express");
const test = require("node:test");
const platformControlRoutes = require("./platformControlRoutes");

test("platform control-center APIs reject gym and anonymous sessions", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/control", platformControlRoutes);
  const server = await new Promise((resolve, reject) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); listener.once("error", reject); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/control/gyms`);
  assert.equal(response.status, 401);
  assert.match((await response.json()).message, /Platform administrator authentication required/);
  const websites = await fetch(`http://127.0.0.1:${server.address().port}/control/websites`);
  assert.equal(websites.status, 401);
  assert.match((await websites.json()).message, /Platform administrator authentication required/);
});
