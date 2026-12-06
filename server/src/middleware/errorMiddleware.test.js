const assert = require("node:assert/strict");
const test = require("node:test");
const errorHandler = require("./errorMiddleware");
const { createResponse } = require("../tests/runtimeTestUtils");

test("database errors return safe status and do not log host, query, or stack details", (t) => {
  let logged;
  t.mock.method(console, "error", (...args) => { logged = args; });
  const error = Object.assign(new Error("Cannot reach db.example.test; token=private"), {
    code: "P1001",
    meta: { modelName: "Gym", database_location: "db.example.test:6543" },
  });
  error.stack = `${error.stack}\n at database db.example.test:6543`;
  const res = createResponse();

  errorHandler(error, {
    method: "GET",
    path: "/api/v1/auth/me",
    originalUrl: "/api/v1/auth/me?token=private",
  }, res, (forwarded) => { throw forwarded; });

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.message, "Database temporarily unavailable.");
  const logText = JSON.stringify(logged);
  assert.match(logText, /P1001/);
  assert.match(logText, /Gym/);
  assert.doesNotMatch(logText, /db\.example\.test|private|database_location|stack/i);
});

test("SMTP setup errors show a safe actionable message without leaking provider details", (t) => {
  let logged;
  t.mock.method(console, "error", (...args) => { logged = args; });
  const res = createResponse();
  errorHandler(Object.assign(new Error("smtp.example.test private auth detail"), { status: 503, code: "EMAIL_DELIVERY_UNAVAILABLE" }), {
    method: "POST", path: "/api/v1/platform/applications/direct-provision", originalUrl: "/api/v1/platform/applications/direct-provision",
  }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 503);
  assert.match(res.body.message, /could not verify Gmail SMTP or send its test email/i);
  assert.doesNotMatch(JSON.stringify(logged), /smtp\.example\.test|private auth detail/i);
});
