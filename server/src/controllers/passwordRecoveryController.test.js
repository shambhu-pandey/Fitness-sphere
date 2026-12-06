const assert = require("node:assert/strict");
const test = require("node:test");
const passwordRecoveryService = require("../services/passwordRecoveryService");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const {
  requestGymOwnerOtp, verifyGymOwnerOtp, setGymOwnerPassword,
  requestPlatformAdminOtp, verifyPlatformAdminOtp, setPlatformAdminPassword,
} = require("./passwordRecoveryController");

const grant = "g".repeat(43);

test("OTP request response stays generic and never contains the verification code", async (t) => {
  let serviceArgs;
  stubMethod(t, passwordRecoveryService, "requestOtp", async (args) => { serviceArgs = args; return { emailDeliveryConfigured: true }; });
  const res = createResponse();
  await requestGymOwnerOtp({ body: { email: " OWNER@EXAMPLE.TEST " }, gym: { id: "a".repeat(24) } }, res, (error) => { throw error; });
  assert.deepEqual(serviceArgs, { email: "owner@example.test", portal: "gym", gymId: "a".repeat(24) });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.message, /if the account is eligible/i);
  assert.equal("otp" in res.body, false);
});

test("OTP request reports centrally unavailable email configuration without account details", async (t) => {
  stubMethod(t, passwordRecoveryService, "requestOtp", async () => ({ emailDeliveryConfigured: false }));
  const res = createResponse();
  await requestPlatformAdminOtp({ body: { email: "admin@example.test" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 503);
  assert.match(res.body.message, /temporarily unavailable/i);
  assert.equal("otp" in res.body, false);
});

test("OTP request reports delivery failure unless the email provider accepts the message", async (t) => {
  stubMethod(t, passwordRecoveryService, "requestOtp", async () => {
    throw Object.assign(new Error("safe message"), { code: "EMAIL_DELIVERY_UNAVAILABLE", status: 503 });
  });
  const res = createResponse();
  await requestGymOwnerOtp({ body: { email: "owner@example.test" }, gym: { id: "b".repeat(24) } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message.includes("owner@example.test"), false);
});

test("OTP verification rejects malformed and invalid codes generically; valid code returns only a reset grant", async (t) => {
  let calls = 0;
  stubMethod(t, passwordRecoveryService, "verifyOtp", async (args) => {
    calls += 1;
    assert.equal(args.portal, "platform");
    assert.equal(args.otp, "123456");
    return { verificationToken: grant };
  });
  const malformed = createResponse();
  await verifyPlatformAdminOtp({ body: { email: "admin@example.test", otp: "12345x" } }, malformed, (error) => { throw error; });
  assert.equal(malformed.statusCode, 400);
  assert.equal(calls, 0);

  const valid = createResponse();
  await verifyPlatformAdminOtp({ body: { email: "admin@example.test", otp: "123456" } }, valid, (error) => { throw error; });
  assert.deepEqual(valid.body, { success: true, verificationToken: grant });
  assert.equal(JSON.stringify(valid.body).includes("123456"), false);

  stubMethod(t, passwordRecoveryService, "verifyOtp", async () => { throw Object.assign(new Error("private"), { code: "OTP_INVALID" }); });
  const invalid = createResponse();
  await verifyGymOwnerOtp({ body: { email: "owner@example.test", otp: "123456" }, gym: { id: "b".repeat(24) } }, invalid, (error) => { throw error; });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.body.message, malformed.body.message);
});

test("password setup validates strength server-side and returns success only after the service completes", async (t) => {
  let args;
  stubMethod(t, passwordRecoveryService, "resetPasswordWithOtp", async (value) => { args = value; });
  const weak = createResponse();
  await setGymOwnerPassword({ body: { verificationToken: grant, password: "weakpassword" }, gym: { id: "c".repeat(24) } }, weak, (error) => { throw error; });
  assert.equal(weak.statusCode, 400);
  assert.equal(args, undefined);

  const success = createResponse();
  await setGymOwnerPassword({ body: { verificationToken: grant, password: "StrongPass123" }, gym: { id: "c".repeat(24) } }, success, (error) => { throw error; });
  assert.deepEqual(args, { verificationToken: grant, password: "StrongPass123", portal: "gym", gymId: "c".repeat(24) });
  assert.equal(success.body.success, true);

  const admin = createResponse();
  await setPlatformAdminPassword({ body: { verificationToken: grant, password: "StrongPass123" } }, admin, (error) => { throw error; });
  assert.equal(args.portal, "platform");
  assert.equal(args.gymId, undefined);
});
