const assert = require("node:assert/strict");
const test = require("node:test");
const nodemailer = require("nodemailer");
const { stubMethod } = require("../tests/runtimeTestUtils");
const emailService = require("./emailService");

const setSmtpEnvironment = (t) => {
  const names = ["EMAIL_PROVIDER", "RESEND_API_KEY", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  Object.assign(process.env, {
    EMAIL_PROVIDER: "smtp", RESEND_API_KEY: "",
    SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "587", SMTP_SECURE: "false",
    SMTP_USER: "sender@example.test", SMTP_PASSWORD: "test-secret", MAIL_FROM: "Fitness Sphere <sender@example.test>",
  });
  t.after(() => names.forEach((name) => previous[name] === undefined ? delete process.env[name] : process.env[name] = previous[name]));
};

test("shared email delivery sends branded HTML and plain text over authenticated STARTTLS", async (t) => {
  setSmtpEnvironment(t);
  let transportOptions;
  let sent;
  stubMethod(t, nodemailer, "createTransport", (options) => {
    transportOptions = options;
    return { sendMail: async (message) => { sent = message; return { messageId: "test-message" }; } };
  });
  assert.equal(emailService.isEmailConfigured(), true);
  assert.deepEqual(emailService.getEmailConfigurationStatus(), {
    provider: "smtp",
    configured: true,
    resendApiKeyConfigured: false,
    mailFromConfigured: true,
    smtpHostConfigured: true,
    smtpPortConfigured: true,
    smtpSecureConfigured: true,
    smtpUserConfigured: true,
    smtpPasswordConfigured: true,
    mailFromConfigured: true,
  });
  await emailService.sendFitnessSphereEmail({
    to: "owner@example.test", subject: "Reset", heading: "Reset password",
    paragraphs: ["Use this link <safely>"], actionUrl: "https://fitness.example/reset?token=secret",
    actionLabel: "Set password", portal: "GYM OWNER PORTAL",
  });
  assert.equal(transportOptions.host, "smtp.gmail.com");
  assert.equal(transportOptions.port, 587);
  assert.equal(transportOptions.secure, false);
  assert.equal(transportOptions.tls.minVersion, "TLSv1.2");
  assert.equal(sent.to, "owner@example.test");
  assert.match(sent.html, /Fitness<span/);
  assert.match(sent.html, /&lt;safely&gt;/);
  assert.match(sent.text, /GYM OWNER PORTAL/);
  assert.match(sent.text, /token=secret/);
});

test("invalid SMTP port or TLS mode makes email delivery unavailable", (t) => {
  setSmtpEnvironment(t);
  process.env.SMTP_PORT = "smtp";
  assert.equal(emailService.isEmailConfigured(), false);
  process.env.SMTP_PORT = "587";
  process.env.SMTP_SECURE = "sometimes";
  assert.equal(emailService.isEmailConfigured(), false);
});

test("platform setup verifies SMTP authentication and sends a real test message before provisioning", async (t) => {
  setSmtpEnvironment(t);
  let verifyCalls = 0;
  const sent = [];
  stubMethod(t, nodemailer, "createTransport", () => ({
    verify: async () => { verifyCalls += 1; return true; },
    sendMail: async (message) => { sent.push(message); return { accepted: [message.to], messageId: "provider-accepted" }; },
  }));
  const result = await emailService.sendEmailSetupTest("platform@example.test");
  assert.deepEqual(result, { accepted: true });
  assert.equal(verifyCalls, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "platform@example.test");
  assert.equal(sent[0].subject, "Fitness Sphere email setup test");
});

test("platform setup blocks when SMTP is absent", async (t) => {
  const previous = process.env.SMTP_PASSWORD;
  delete process.env.SMTP_PASSWORD;
  t.after(() => previous === undefined ? delete process.env.SMTP_PASSWORD : process.env.SMTP_PASSWORD = previous);
  await assert.rejects(emailService.sendEmailSetupTest("platform@example.test"), { code: "EMAIL_NOT_CONFIGURED", status: 503 });
});

test("provider authentication failure is returned as a safe setup error", async (t) => {
  setSmtpEnvironment(t);
  stubMethod(t, nodemailer, "createTransport", () => ({ verify: async () => { throw new Error("private-auth-detail"); } }));
  await assert.rejects(emailService.sendEmailSetupTest("platform@example.test"), (error) => {
    assert.equal(error.code, "EMAIL_DELIVERY_UNAVAILABLE");
    assert.equal(error.status, 503);
    assert.equal(error.message.includes("private-auth-detail"), false);
    return true;
  });
});

test("email configuration is considered unavailable when any required credential is missing", (t) => {
  const previous = process.env.SMTP_PASSWORD;
  delete process.env.SMTP_PASSWORD;
  t.after(() => previous === undefined ? delete process.env.SMTP_PASSWORD : process.env.SMTP_PASSWORD = previous);
  assert.equal(emailService.isEmailConfigured(), false);
});

const setResendEnvironment = (t) => {
  const names = ["EMAIL_PROVIDER", "RESEND_API_KEY", "MAIL_FROM", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  Object.assign(process.env, {
    EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test_secret", MAIL_FROM: "Fitness Sphere <security@example.test>",
    SMTP_HOST: "", SMTP_PORT: "", SMTP_SECURE: "", SMTP_USER: "", SMTP_PASSWORD: "",
  });
  t.after(() => names.forEach((name) => previous[name] === undefined ? delete process.env[name] : process.env[name] = previous[name]));
};

test("Resend sends the shared branded email through its authenticated API and requires an accepted message ID", async (t) => {
  setResendEnvironment(t);
  let request;
  t.mock.method(globalThis, "fetch", async (...args) => {
    request = args;
    return { ok: true, status: 200, json: async () => ({ id: "resend-message-id" }) };
  });
  const result = await emailService.sendFitnessSphereEmail({
    to: "owner@example.test", subject: "Your code", heading: "Verify your email",
    paragraphs: ["Your code is 123456."], portal: "GYM OWNER PORTAL SECURITY",
  });
  assert.deepEqual(result, { accepted: ["owner@example.test"], messageId: "resend-message-id", provider: "resend" });
  assert.equal(request[0], "https://api.resend.com/emails");
  assert.equal(request[1].method, "POST");
  assert.equal(request[1].headers.Authorization, "Bearer re_test_secret");
  assert.equal(request[1].signal instanceof AbortSignal, true);
  assert.equal(request[1].signal.aborted, false);
  const body = JSON.parse(request[1].body);
  assert.equal(body.from, process.env.MAIL_FROM);
  assert.deepEqual(body.to, ["owner@example.test"]);
  assert.match(body.html, /Fitness<span/);
  assert.match(body.text, /GYM OWNER PORTAL SECURITY/);
  assert.equal(emailService.getEmailConfigurationStatus().provider, "resend");
});

test("Resend rejects are reduced to safe provider codes and never expose response details", async (t) => {
  setResendEnvironment(t);
  t.mock.method(globalThis, "fetch", async () => ({ ok: false, status: 401, json: async () => ({ message: "secret API key rejected" }) }));
  await assert.rejects(emailService.sendFitnessSphereEmail({ to: "owner@example.test", subject: "Test", heading: "Test", paragraphs: [] }), (error) => {
    assert.equal(error.code, "RESEND_HTTP_401");
    assert.doesNotMatch(error.message, /secret API key rejected|re_test_secret/);
    return true;
  });
});

test("Resend requests time out with a safe code", async (t) => {
  setResendEnvironment(t);
  t.mock.method(globalThis, "fetch", async () => { throw Object.assign(new Error("sensitive network detail"), { name: "TimeoutError" }); });
  await assert.rejects(emailService.sendFitnessSphereEmail({ to: "owner@example.test", subject: "Test", heading: "Test", paragraphs: [] }), (error) => {
    assert.equal(error.code, "EMAIL_PROVIDER_TIMEOUT");
    assert.doesNotMatch(error.message, /sensitive network detail/);
    return true;
  });
});

test("Resend setup test authenticates by sending an actual test email", async (t) => {
  setResendEnvironment(t);
  let body;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ id: "accepted-id" }) };
  });
  assert.deepEqual(await emailService.sendEmailSetupTest("platform@example.test"), { accepted: true });
  assert.deepEqual(body.to, ["platform@example.test"]);
  assert.equal(body.subject, "Fitness Sphere email setup test");
});
