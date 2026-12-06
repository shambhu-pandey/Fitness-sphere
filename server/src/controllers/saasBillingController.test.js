const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { stubMethod, createResponse } = require("../tests/runtimeTestUtils");

const originalKeyId = process.env.RAZORPAY_KEY_ID;
const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;
process.env.RAZORPAY_KEY_ID = "rzp_test_saas_unit";
process.env.RAZORPAY_KEY_SECRET = "saas-test-secret";

const razorpayConfig = require("../config/razorpay");
const {
  createSubscriptionCheckout,
  verifySignature,
  verifySubscriptionCheckout,
} = require("./saasBillingController");

test.after(() => {
  if (originalKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
  else process.env.RAZORPAY_KEY_ID = originalKeyId;
  if (originalKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
  else process.env.RAZORPAY_KEY_SECRET = originalKeySecret;
});

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const planId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const subscriptionId = "cccccccccccccccccccccccc";
const invoiceId = "dddddddddddddddddddddddd";
const paymentRecordId = "eeeeeeeeeeeeeeeeeeeeeeee";
const throwNext = (error) => {
  if (error) throw error;
};

const request = (overrides = {}) => ({
  gym: { id: gymId, slug: "test-gym" },
  user: { id: "ffffffffffffffffffffffff", role: "GYM_OWNER" },
  body: {},
  get: (name) => name === "Idempotency-Key" ? "checkout-key-1" : undefined,
  ...overrides,
});

const createPlan = (overrides = {}) => ({
  id: planId,
  code: "professional",
  name: "Professional",
  description: "Demo plan",
  monthlyPrice: 1499,
  yearlyPrice: 14990,
  currency: "INR",
  memberLimit: 500,
  staffLimit: 15,
  features: [],
  isActive: true,
  isDemo: true,
  ...overrides,
});

const createSubscription = (overrides = {}) => ({
  id: subscriptionId,
  gymId,
  planId: "999999999999999999999999",
  billingCycle: "monthly",
  status: "trialing",
  plan: { id: "999999999999999999999999", name: "Starter" },
  ...overrides,
});

test("Razorpay subscription signatures reject tampering and malformed values", () => {
  const orderId = "order_test_123";
  const paymentId = "pay_test_456";
  const signature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(verifySignature(orderId, paymentId, signature), true);
  assert.equal(verifySignature(orderId, paymentId, "f".repeat(64)), false);
  assert.equal(verifySignature(orderId, paymentId, "malformed"), false);
});

test("checkout creates a tenant-scoped demo invoice and Razorpay order", async (t) => {
  let orderArgs;
  let invoiceCreateArgs;
  let paymentCreateArgs;
  const plan = createPlan();
  const subscription = createSubscription();

  stubMethod(t, prisma.saasSubscription, "findUnique", async () => subscription);
  stubMethod(t, prisma.saasPlan, "findFirst", async (args) => {
    assert.deepEqual(args.where, { id: planId, isActive: true });
    return plan;
  });
  stubMethod(t, prisma.platformInvoice, "findUnique", async () => null);
  stubMethod(t, razorpayConfig.getRazorpay().orders, "create", async (args) => {
    orderArgs = args;
    return { id: "order_test_123", amount: 149900, currency: "INR" };
  });
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    platformInvoice: {
      create: async (args) => {
        invoiceCreateArgs = args;
        return { ...args.data, createdAt: new Date(), plan };
      },
    },
    platformPayment: {
      create: async (args) => {
        paymentCreateArgs = args;
        return args.data;
      },
    },
  }));

  const res = createResponse();
  await createSubscriptionCheckout(request({
    body: { planId, billingCycle: "monthly" },
  }), res, throwNext);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.order.id, "order_test_123");
  assert.equal(res.body.order.amount, 149900);
  assert.equal(invoiceCreateArgs.data.gymId, gymId);
  assert.equal(invoiceCreateArgs.data.subscriptionId, subscriptionId);
  assert.equal(invoiceCreateArgs.data.planId, planId);
  assert.equal(invoiceCreateArgs.data.amount, 1499);
  assert.equal(invoiceCreateArgs.data.idempotencyKey, "checkout-key-1");
  assert.equal(paymentCreateArgs.data.gymId, gymId);
  assert.equal(paymentCreateArgs.data.invoiceId, invoiceCreateArgs.data.id);
  assert.equal(orderArgs.amount, 149900);
  assert.equal(orderArgs.notes.gymId, gymId);
});

test("checkout refuses to reuse an idempotency key for another plan", async (t) => {
  const plan = createPlan();
  stubMethod(t, prisma.saasSubscription, "findUnique", async () => createSubscription());
  stubMethod(t, prisma.saasPlan, "findFirst", async () => plan);
  stubMethod(t, prisma.platformInvoice, "findUnique", async () => ({
    planId: "888888888888888888888888",
    billingCycle: "monthly",
  }));
  stubMethod(t, razorpayConfig.getRazorpay().orders, "create", async () => {
    assert.fail("A mismatched idempotency request must not create another order");
  });

  const res = createResponse();
  await createSubscriptionCheckout(request({
    body: { planId, billingCycle: "monthly" },
  }), res, throwNext);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /different subscription selection/i);
});

test("invalid tenant-owned payment signatures never call the provider", async (t) => {
  const orderId = "order_test_123";
  stubMethod(t, prisma.platformPayment, "findFirst", async (args) => {
    assert.deepEqual(args.where, { gymId, razorpayOrderId: orderId });
    return {
      id: paymentRecordId,
      gymId,
      invoiceId,
      status: "created",
      amount: 1499,
      currency: "INR",
      razorpayOrderId: orderId,
      invoice: { id: invoiceId, billingCycle: "monthly", status: "pending" },
    };
  });
  stubMethod(t, razorpayConfig.getRazorpay().payments, "fetch", async () => {
    assert.fail("An invalid signature must not trigger provider verification");
  });

  const res = createResponse();
  await verifySubscriptionCheckout(request({
    body: {
      razorpay_order_id: orderId,
      razorpay_payment_id: "pay_test_456",
      razorpay_signature: "0".repeat(64),
    },
  }), res, throwNext);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /signature verification failed/i);
});

test("captured tenant payment atomically pays its invoice and activates the gym subscription", async (t) => {
  const orderId = "order_test_123";
  const paymentId = "pay_test_456";
  const paidAt = new Date("2026-01-15T10:00:00.000Z");
  const signature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const plan = createPlan();
  const invoice = {
    id: invoiceId,
    gymId,
    subscriptionId,
    planId,
    invoiceNumber: "BMW-INV-20260115-AB12CD34",
    billingCycle: "monthly",
    amount: 1499,
    currency: "INR",
    status: "pending",
    paidAt,
    plan,
  };
  const payment = {
    id: paymentRecordId,
    gymId,
    invoiceId,
    status: "created",
    amount: 1499,
    currency: "INR",
    razorpayOrderId: orderId,
    invoice,
  };
  let paymentUpdate;
  let invoiceUpdate;
  let subscriptionUpdate;
  let gymUpdate;

  stubMethod(t, prisma.platformPayment, "findFirst", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return payment;
  });
  stubMethod(t, razorpayConfig.getRazorpay().payments, "fetch", async (id) => {
    assert.equal(id, paymentId);
    return {
      order_id: orderId,
      amount: 149900,
      currency: "INR",
      status: "captured",
      created_at: paidAt.getTime() / 1000,
    };
  });
  stubMethod(t, prisma, "$transaction", async (callback, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return callback({
      platformPayment: {
        findUnique: async (args) => {
          assert.deepEqual(args.where, { gymId_id: { gymId, id: paymentRecordId } });
          return payment;
        },
        update: async (args) => {
          paymentUpdate = args;
          return args.data;
        },
      },
      platformInvoice: {
        update: async (args) => {
          invoiceUpdate = args;
          return { ...invoice, ...args.data, plan };
        },
      },
      saasSubscription: {
        update: async (args) => {
          subscriptionUpdate = args;
          return args.data;
        },
      },
      gym: {
        update: async (args) => {
          gymUpdate = args;
          return args.data;
        },
      },
    });
  });

  const res = createResponse();
  await verifySubscriptionCheckout(request({
    body: {
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    },
  }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(paymentUpdate.data.status, "captured");
  assert.equal(paymentUpdate.data.razorpayPaymentId, paymentId);
  assert.equal(invoiceUpdate.where.gymId_id.gymId, gymId);
  assert.equal(invoiceUpdate.data.status, "paid");
  assert.equal(subscriptionUpdate.where.gymId, gymId);
  assert.equal(subscriptionUpdate.data.planId, planId);
  assert.equal(subscriptionUpdate.data.status, "active");
  assert.equal(subscriptionUpdate.data.currentPeriodEnd.toISOString(), "2026-02-15T10:00:00.000Z");
  assert.deepEqual(gymUpdate, {
    where: { id: gymId },
    data: { status: "active" },
  });
});
