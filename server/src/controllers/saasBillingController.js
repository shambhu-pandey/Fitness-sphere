const crypto = require("crypto");
const { prisma } = require("../config/prisma");
const {
  getRazorpay,
  getRazorpayKeyId,
  isRazorpayConfigured,
  isRazorpayTestMode,
} = require("../config/razorpay");
const {
  addBillingPeriod,
  refreshSaasSubscription,
} = require("../services/saasSubscriptionService");
const generateObjectId = require("../utils/generateObjectId");
const { invalidateTenantCache } = require("../middleware/tenantMiddleware");
const {
  checkoutSchema,
  verifyCheckoutSchema,
} = require("../validators/saasBillingValidator");

const toPlanResponse = (plan) => ({
  ...plan,
  monthlyPrice: Number(plan.monthlyPrice),
  yearlyPrice: Number(plan.yearlyPrice),
});

const toInvoiceResponse = (invoice) => ({
  ...invoice,
  subtotalAmount: Number(invoice.subtotalAmount ?? invoice.amount),
  taxRatePercent: Number(invoice.taxRatePercent || 0),
  taxAmount: Number(invoice.taxAmount || 0),
  amount: Number(invoice.amount),
  plan: invoice.plan ? {
    id: invoice.plan.id,
    code: invoice.plan.code,
    name: invoice.plan.name,
  } : null,
  payments: (invoice.payments || []).map((payment) => ({
    id: payment.id,
    status: payment.status,
    provider: payment.provider,
    paidAt: payment.paidAt,
  })),
});

const verifySignature = (orderId, paymentId, signature) => {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !/^[0-9a-f]{64}$/i.test(signature)) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length &&
    crypto.timingSafeEqual(received, expected);
};

const getSubscriptionOverview = async (req, res, next) => {
  try {
    const subscription = await refreshSaasSubscription(req.gym.id);
    const [plans, invoices] = await Promise.all([
      prisma.saasPlan.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.platformInvoice.findMany({
        where: { gymId: req.gym.id },
        include: {
          plan: { select: { id: true, code: true, name: true } },
          payments: {
            select: { id: true, status: true, provider: true, paidAt: true },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

    invalidateTenantCache(req.gym.slug);
    return res.status(200).json({
      success: true,
      subscription: {
        ...subscription,
        plan: toPlanResponse(subscription.plan),
      },
      plans: plans.map(toPlanResponse),
      invoices: invoices.map(toInvoiceResponse),
      paymentMode: isRazorpayTestMode ? "test" : "live",
      paymentConfigured: isRazorpayConfigured,
    });
  } catch (error) {
    return next(error);
  }
};

const createSubscriptionCheckout = async (req, res, next) => {
  try {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription selection.",
        errors: parsed.error.flatten(),
      });
    }

    const idempotencyKey = req.get("Idempotency-Key");
    if (
      !idempotencyKey ||
      idempotencyKey.length > 100 ||
      !/^[a-zA-Z0-9._:-]+$/.test(idempotencyKey)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid Idempotency-Key header is required.",
      });
    }
    if (!isRazorpayConfigured) {
      return res.status(503).json({
        success: false,
        message: "SaaS online payments are not configured.",
      });
    }

    const subscription = await refreshSaasSubscription(req.gym.id);
    const plan = await prisma.saasPlan.findFirst({
      where: { id: parsed.data.planId, isActive: true },
    });
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: "The selected SaaS plan is not available.",
      });
    }
    if (plan.isDemo && !isRazorpayTestMode) {
      return res.status(503).json({
        success: false,
        message: "Demo plan prices can only be charged with Razorpay test credentials.",
      });
    }
    if (
      subscription.planId === plan.id &&
      subscription.billingCycle === parsed.data.billingCycle &&
      ["active", "trialing"].includes(subscription.status)
    ) {
      return res.status(409).json({
        success: false,
        message: "This gym is already using the selected plan and billing cycle.",
      });
    }

    const existingInvoice = await prisma.platformInvoice.findUnique({
      where: {
        gymId_idempotencyKey: {
          gymId: req.gym.id,
          idempotencyKey,
        },
      },
      include: { payments: { orderBy: { createdAt: "desc" } } },
    });
    if (existingInvoice) {
      if (
        existingInvoice.planId !== plan.id ||
        existingInvoice.billingCycle !== parsed.data.billingCycle
      ) {
        return res.status(409).json({
          success: false,
          message: "This Idempotency-Key was already used for a different subscription selection.",
        });
      }
      const existingPayment = existingInvoice.payments[0];
      if (existingInvoice.status !== "pending" || !existingPayment ||
        existingPayment.status !== "created") {
        return res.status(409).json({
          success: false,
          message: "This subscription checkout has already been processed.",
        });
      }

      return res.status(200).json({
        success: true,
        reused: true,
        invoice: toInvoiceResponse(existingInvoice),
        order: {
          id: existingPayment.razorpayOrderId,
          amount: Math.round(Number(existingPayment.amount) * 100),
          currency: existingPayment.currency,
        },
        keyId: getRazorpayKeyId(),
      });
    }

    const subtotalAmount = Number(
      parsed.data.billingCycle === "yearly"
        ? plan.yearlyPrice
        : plan.monthlyPrice
    );
    const configuredTaxRate = Number(process.env.SAAS_TAX_RATE_PERCENT || 0);
    const taxRatePercent = Number.isFinite(configuredTaxRate) && configuredTaxRate >= 0 && configuredTaxRate <= 100 ? configuredTaxRate : 0;
    const taxAmount = Number((subtotalAmount * taxRatePercent / 100).toFixed(2));
    const amount = Number((subtotalAmount + taxAmount).toFixed(2));
    const amountPaise = Math.round(amount * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      return res.status(400).json({
        success: false,
        message: "The selected plan has an invalid price.",
      });
    }

    const now = new Date();
    const invoiceId = generateObjectId();
    const invoiceNumber = `BMW-INV-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const order = await getRazorpay().orders.create({
      amount: amountPaise,
      currency: plan.currency,
      receipt: `sub_${invoiceId}`,
      notes: {
        gymId: req.gym.id,
        invoiceId,
        planCode: plan.code,
        billingCycle: parsed.data.billingCycle,
      },
    });

    const invoice = await prisma.$transaction(async (tx) => {
      const createdInvoice = await tx.platformInvoice.create({
        data: {
          id: invoiceId,
          gymId: req.gym.id,
          subscriptionId: subscription.id,
          planId: plan.id,
          invoiceNumber,
          billingCycle: parsed.data.billingCycle,
          subtotalAmount,
          taxRatePercent,
          taxAmount,
          amount,
          currency: plan.currency,
          status: "pending",
          dueDate: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          idempotencyKey,
        },
      });
      await tx.platformPayment.create({
        data: {
          id: generateObjectId(),
          gymId: req.gym.id,
          invoiceId: createdInvoice.id,
          amount,
          currency: plan.currency,
          razorpayOrderId: order.id,
          metadata: { planCode: plan.code, billingCycle: parsed.data.billingCycle },
        },
      });
      return createdInvoice;
    });

    invalidateTenantCache(req.gym.slug);
    return res.status(201).json({
      success: true,
      invoice: toInvoiceResponse(invoice),
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
      },
      keyId: getRazorpayKeyId(),
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "This subscription checkout already exists. Retry with a new request.",
      });
    }
    return next(error);
  }
};

const verifySubscriptionCheckout = async (req, res, next) => {
  try {
    const parsed = verifyCheckoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription payment verification details.",
        errors: parsed.error.flatten(),
      });
    }
    if (!isRazorpayConfigured) {
      return res.status(503).json({
        success: false,
        message: "SaaS online payments are not configured.",
      });
    }

    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = parsed.data;
    const payment = await prisma.platformPayment.findFirst({
      where: { gymId: req.gym.id, razorpayOrderId: orderId },
      include: { invoice: { include: { plan: true } } },
    });
    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Subscription payment order not found.",
      });
    }
    if (!verifySignature(orderId, paymentId, signature)) {
      return res.status(400).json({
        success: false,
        message: "Payment signature verification failed.",
      });
    }
    if (payment.status === "captured" && payment.razorpayPaymentId === paymentId) {
      return res.status(200).json({
        success: true,
        message: "Subscription payment was already verified.",
        invoice: toInvoiceResponse(payment.invoice),
      });
    }
    if (payment.status !== "created") {
      return res.status(409).json({
        success: false,
        message: "This subscription payment cannot be processed again.",
      });
    }

    const providerPayment = await getRazorpay().payments.fetch(paymentId);
    if (
      providerPayment.order_id !== orderId ||
      providerPayment.amount !== Math.round(Number(payment.amount) * 100) ||
      providerPayment.currency !== payment.currency
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment details do not match the subscription invoice.",
      });
    }
    if (providerPayment.status !== "captured") {
      return res.status(409).json({
        success: false,
        message: "Payment has not been captured yet.",
        paymentStatus: providerPayment.status,
      });
    }

    const paidAt = providerPayment.created_at
      ? new Date(providerPayment.created_at * 1000)
      : new Date();
    const periodEnd = addBillingPeriod(paidAt, payment.invoice.billingCycle);
    const result = await prisma.$transaction(async (tx) => {
      const currentPayment = await tx.platformPayment.findUnique({
        where: {
          gymId_id: {
            gymId: req.gym.id,
            id: payment.id,
          },
        },
        include: { invoice: { include: { plan: true } } },
      });
      if (
        currentPayment.status === "captured" &&
        currentPayment.razorpayPaymentId === paymentId
      ) {
        return { alreadyProcessed: true, invoice: currentPayment.invoice };
      }
      if (currentPayment.status !== "created" || currentPayment.invoice.status !== "pending") {
        return { error: "SUBSCRIPTION_PAYMENT_ALREADY_PROCESSED" };
      }

      await tx.platformPayment.update({
        where: {
          gymId_id: {
            gymId: req.gym.id,
            id: payment.id,
          },
        },
        data: {
          status: "captured",
          razorpayPaymentId: paymentId,
          paidAt,
        },
      });
      const paidInvoice = await tx.platformInvoice.update({
        where: {
          gymId_id: {
            gymId: req.gym.id,
            id: payment.invoiceId,
          },
        },
        data: { status: "paid", paidAt },
        include: { plan: { select: { id: true, code: true, name: true } } },
      });
      await tx.saasSubscription.update({
        where: { gymId: req.gym.id },
        data: {
          planId: paidInvoice.planId,
          billingCycle: paidInvoice.billingCycle,
          status: "active",
          trialStartAt: null,
          trialEndAt: null,
          currentPeriodStart: paidAt,
          currentPeriodEnd: periodEnd,
          nextBillingAt: periodEnd,
          gracePeriodEndAt: null,
          cancelledAt: null,
        },
      });
      await tx.gym.update({
        where: { id: req.gym.id },
        data: { status: "active" },
      });
      return { alreadyProcessed: false, invoice: paidInvoice };
    }, { isolationLevel: "Serializable" });

    if (result.error) {
      return res.status(409).json({
        success: false,
        message: "Subscription payment could not be recorded. Please contact support.",
        code: result.error,
      });
    }
    invalidateTenantCache(req.gym.slug);
    return res.status(200).json({
      success: true,
      message: result.alreadyProcessed
        ? "Subscription payment was already verified."
        : "Payment verified and subscription updated.",
      invoice: toInvoiceResponse(result.invoice),
    });
  } catch (error) {
    return next(error);
  }
};

const cancelSaasSubscription = async (req, res, next) => {
  try {
    const subscription = await refreshSaasSubscription(req.gym.id);
    if (subscription.status === "cancelled") {
      return res.status(200).json({
        success: true,
        message: "Subscription is already set to cancel.",
        subscription,
      });
    }
    if (subscription.status === "suspended") {
      return res.status(409).json({
        success: false,
        message: "A suspended subscription cannot be cancelled.",
      });
    }

    const updated = await prisma.saasSubscription.update({
      where: { gymId: req.gym.id },
      data: {
        status: "cancelled",
        cancelledAt: new Date(),
        ...(subscription.status === "past_due" && subscription.gracePeriodEndAt
          ? { currentPeriodEnd: subscription.gracePeriodEndAt }
          : {}),
      },
      include: { plan: true },
    });
    invalidateTenantCache(req.gym.slug);
    return res.status(200).json({
      success: true,
      message: "Subscription cancellation scheduled.",
      subscription: {
        ...updated,
        plan: toPlanResponse(updated.plan),
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  cancelSaasSubscription,
  createSubscriptionCheckout,
  getSubscriptionOverview,
  verifySignature,
  verifySubscriptionCheckout,
};
