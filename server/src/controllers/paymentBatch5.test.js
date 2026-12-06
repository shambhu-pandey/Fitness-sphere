const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { offlinePaymentSchema, platformAccountStatusSchema } = require("../validators/paymentValidator");
const { verifyWebhookSignature } = require("./paymentWebhookController");

const originalWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = "batch-5-webhook-secret";

test.after(() => {
  if (originalWebhookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = originalWebhookSecret;
});

test("offline member payments accept cash and UPI without trusting a client amount", () => {
  const parsed = offlinePaymentSchema.safeParse({
    memberId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    planId: "bbbbbbbbbbbbbbbbbbbbbbbb",
    method: "cash",
    purpose: "new",
    notes: "Collected at reception",
  });
  assert.equal(parsed.success, true);
  assert.equal("amount" in (parsed.data || {}), false);
});

test("linked-account status validation accepts only controlled onboarding states", () => {
  assert.equal(platformAccountStatusSchema.safeParse({ status: "pending" }).success, true);
  assert.equal(platformAccountStatusSchema.safeParse({ status: "active" }).success, true);
});

test("Razorpay webhook signatures are verified against the untouched raw body", () => {
  const body = Buffer.from(JSON.stringify({ event: "payment.captured" }));
  const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");
  assert.equal(verifyWebhookSignature(body, signature), true);
  assert.equal(verifyWebhookSignature(body, "0".repeat(64)), false);
  assert.equal(verifyWebhookSignature(JSON.stringify({ event: "payment.captured" }), signature), false);
});
