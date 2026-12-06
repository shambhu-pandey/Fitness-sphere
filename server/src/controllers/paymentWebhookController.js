
const crypto = require("crypto");
const { prisma } = require("../config/prisma");

const {
  recordCapturedPayment,
  activateMembershipWithRetry,
} = require("./paymentController");
const { addBillingPeriod } = require("../services/saasSubscriptionService");

const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000;

const verifyWebhookSignature = (rawBody, signature) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (
    !secret ||
    !Buffer.isBuffer(rawBody) ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest();

  const received = Buffer.from(signature, "hex");

  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
};

const getSafeErrorCode = (error) => {
  const allowedCodes = [
    "PAYMENT_NOT_FOUND",
    "PAYMENT_ALREADY_REFUNDED",
    "PAYMENT_ID_MISMATCH",
    "PAYMENT_DETAILS_MISMATCH",
    "MEMBER_INACTIVE",
    "PLAN_NOT_FOUND",
    "INVALID_START_DATE",
    "PREVIOUS_MEMBERSHIP_NOT_FOUND",
    "OVERLAPPING_MEMBERSHIP",
    "P2034",
    "P2002",
  ];

  if (allowedCodes.includes(error?.code)) {
    return error.code;
  }

  return "WEBHOOK_PROCESSING_FAILED";
};

const claimWebhookEvent = async ({
  eventId,
  eventType,
  payload,
}) => {
  try {
    await prisma.paymentWebhookEvent.create({
      data: {
        razorpayEventId: eventId,
        eventType,
        processingStatus: "received",
        payload,
      },
    });
  } catch (error) {
    if (error.code !== "P2002") {
      throw error;
    }
  }

  const existing = await prisma.paymentWebhookEvent.findUnique({
    where: { razorpayEventId: eventId },
  });

  if (!existing) {
    throw new Error("WEBHOOK_EVENT_NOT_FOUND");
  }

  if (existing.processingStatus === "processed") {
    return { alreadyProcessed: true };
  }

  const staleBefore = new Date(
    Date.now() - PROCESSING_TIMEOUT_MS
  );

  const claimed = await prisma.paymentWebhookEvent.updateMany({
    where: {
      razorpayEventId: eventId,
      OR: [
        {
          processingStatus: "received",
        },
        {
          processingStatus: "failed",
        },
        {
          processingStatus: "processing",
          processingStartedAt: {
            lt: staleBefore,
          },
        },
      ],
    },
    data: {
      processingStatus: "processing",
      processingStartedAt: new Date(),
      lastError: null,
      processedAt: null,
    },
  });

  if (claimed.count === 0) {
    const current = await prisma.paymentWebhookEvent.findUnique({
      where: { razorpayEventId: eventId },
    });

    if (current?.processingStatus === "processed") {
      return { alreadyProcessed: true };
    }

    return { busy: true };
  }

  return { claimed: true };
};

const processCapturedPayment = async (providerPayment) => {
  if (!providerPayment?.order_id || !providerPayment?.id) {
    throw new Error("CAPTURED_PAYMENT_PAYLOAD_INCOMPLETE");
  }

  const payment = await prisma.payment.findFirst({
    where: {
      razorpayOrderId: providerPayment.order_id,
    },
  });

  if (!payment) {
    throw new Error("PAYMENT_NOT_FOUND");
  }

  if (
    providerPayment.amount !== Math.round(Number(payment.amount) * 100) ||
    providerPayment.currency !== payment.currency
  ) {
    throw new Error("PAYMENT_DETAILS_MISMATCH");
  }

  const captured = await recordCapturedPayment(
    payment.id,
    providerPayment
  );

  if (captured.error) {
    throw Object.assign(new Error(captured.error), {
      code: captured.error,
    });
  }

  // Capture is now persisted independently.
  // Membership activation can safely be retried.
  const activation = await activateMembershipWithRetry(
    payment.id,
    providerPayment
  );

  if (activation.error) {
    throw Object.assign(new Error(activation.error), {
      code: activation.error,
    });
  }

  if (!activation.membership) {
    throw Object.assign(
      new Error("MEMBERSHIP_ACTIVATION_REQUIRES_REVIEW"),
      { code: "MEMBERSHIP_ACTIVATION_REQUIRES_REVIEW" }
    );
  }

  return activation;
};

const processCapturedPlatformPayment = async (providerPayment) => {
  if (!providerPayment?.order_id || !providerPayment?.id) throw new Error("PLATFORM_PAYMENT_PAYLOAD_INCOMPLETE");
  const payment = await prisma.platformPayment.findUnique({
    where: { razorpayOrderId: providerPayment.order_id },
    include: { invoice: true },
  });
  if (!payment) throw new Error("PLATFORM_PAYMENT_NOT_FOUND");
  if (providerPayment.amount !== Math.round(Number(payment.amount) * 100) || providerPayment.currency !== payment.currency) throw new Error("PLATFORM_PAYMENT_DETAILS_MISMATCH");
  const paidAt = providerPayment.created_at ? new Date(providerPayment.created_at * 1000) : new Date();
  return prisma.$transaction(async (tx) => {
    const current = await tx.platformPayment.findUnique({ where: { gymId_id: { gymId: payment.gymId, id: payment.id } }, include: { invoice: true } });
    if (current.status === "captured" && current.razorpayPaymentId === providerPayment.id) return { alreadyProcessed: true, invoice: current.invoice };
    if (current.status !== "created" || current.invoice.status !== "pending") throw new Error("PLATFORM_PAYMENT_ALREADY_PROCESSED");
    await tx.platformPayment.update({ where: { gymId_id: { gymId: payment.gymId, id: payment.id } }, data: { status: "captured", razorpayPaymentId: providerPayment.id, paidAt, failureReason: null } });
    const invoice = await tx.platformInvoice.update({ where: { gymId_id: { gymId: payment.gymId, id: payment.invoiceId } }, data: { status: "paid", paidAt }, include: { plan: true } });
    await tx.saasSubscription.update({ where: { gymId: payment.gymId }, data: { planId: invoice.planId, billingCycle: invoice.billingCycle, status: "active", trialStartAt: null, trialEndAt: null, currentPeriodStart: paidAt, currentPeriodEnd: addBillingPeriod(paidAt, invoice.billingCycle), nextBillingAt: addBillingPeriod(paidAt, invoice.billingCycle), gracePeriodEndAt: null, cancelledAt: null, paymentFailureCount: 0, lastPaymentFailureAt: null } });
    await tx.gym.update({ where: { id: payment.gymId }, data: { status: "active" } });
    return { alreadyProcessed: false, invoice };
  }, { isolationLevel: "Serializable" });
};

const processFailedPayment = async (providerPayment) => {
  if (!providerPayment?.order_id) {
    throw new Error("FAILED_PAYMENT_PAYLOAD_INCOMPLETE");
  }

  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: {
        razorpayOrderId: providerPayment.order_id,
      },
    });

    if (!payment) {
      return;
    }

    // Never overwrite a successfully captured payment.
    if (
      payment.status !== "created" &&
      payment.status !== "authorized"
    ) {
      return;
    }

    const metadata =
      payment.metadata &&
      typeof payment.metadata === "object" &&
      !Array.isArray(payment.metadata)
        ? payment.metadata
        : {};

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "failed",
        razorpayPaymentId: providerPayment.id || undefined,
        metadata: {
          ...metadata,
          webhookFailureReason:
            typeof providerPayment.error_description === "string"
              ? providerPayment.error_description.slice(0, 300)
              : "Payment failed",
          providerMethod: providerPayment.method || null,
        },
      },
    });
  });
};

const processFailedPlatformPayment = async (providerPayment) => {
  if (!providerPayment?.order_id) throw new Error("FAILED_PLATFORM_PAYMENT_PAYLOAD_INCOMPLETE");
  await prisma.$transaction(async (tx) => {
    const payment = await tx.platformPayment.findUnique({ where: { razorpayOrderId: providerPayment.order_id }, include: { invoice: true } });
    if (!payment || payment.status !== "created") return;
    const reason = typeof providerPayment.error_description === "string" ? providerPayment.error_description.slice(0, 500) : "Payment failed";
    await tx.platformPayment.update({ where: { gymId_id: { gymId: payment.gymId, id: payment.id } }, data: { status: "failed", razorpayPaymentId: providerPayment.id || undefined, failureReason: reason } });
    await tx.platformInvoice.updateMany({ where: { gymId: payment.gymId, id: payment.invoiceId, status: "pending" }, data: { status: "overdue" } });
    await tx.saasSubscription.updateMany({ where: { gymId: payment.gymId }, data: { status: "past_due", paymentFailureCount: { increment: 1 }, lastPaymentFailureAt: new Date() } });
  });
};

const processRefundedPayment = async (providerPayment) => {
  if (!providerPayment?.id) return;
  const payment = await prisma.payment.findFirst({ where: { razorpayPaymentId: providerPayment.id } });
  if (!payment) return;
  const refundedAmount = Number(providerPayment.amount_refunded || providerPayment.amount || 0) / 100;
  await prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { id: payment.id } });
    if (!current) return;
    const total = Math.min(Number(current.amount), refundedAmount || Number(current.amount));
    const status = total >= Number(current.amount) ? "refunded" : "partially_refunded";
    await tx.payment.update({ where: { id: current.id }, data: { status, refundAmount: total, refundedAt: new Date(), refundReference: providerPayment.refund_id || null } });
    if (status === "refunded" && current.membershipId) await tx.membership.updateMany({ where: { id: current.membershipId, gymId: current.gymId, status: "active" }, data: { status: "cancelled" } });
  });
};

const processPlatformRefundedPayment = async (providerPayment) => {
  if (!providerPayment?.id) return;
  const payment = await prisma.platformPayment.findFirst({ where: { razorpayPaymentId: providerPayment.id } });
  if (!payment) return;
  const refundAmount = Number(providerPayment.amount_refunded || providerPayment.amount || 0) / 100;
  await prisma.$transaction(async (tx) => {
    await tx.platformPayment.update({ where: { gymId_id: { gymId: payment.gymId, id: payment.id } }, data: { status: "refunded", refundAmount, refundedAt: new Date() } });
    await tx.platformInvoice.updateMany({ where: { gymId: payment.gymId, id: payment.invoiceId }, data: { status: "void" } });
  });
};

const processTransferEvent = async (providerTransfer, status) => {
  if (!providerTransfer?.id) return;
  await prisma.payment.updateMany({ where: { razorpayTransferId: providerTransfer.id }, data: { transferStatus: status } });
};

const handleRazorpayWebhook = async (req, res) => {
  const signature = req.get("X-Razorpay-Signature");
  const eventId = req.get("X-Razorpay-Event-Id");

  if (!verifyWebhookSignature(req.body, signature)) {
    return res.status(400).json({
      success: false,
      message: "Invalid webhook signature.",
    });
  }

  if (
    typeof eventId !== "string" ||
    !eventId.trim() ||
    eventId.length > 150
  ) {
    return res.status(400).json({
      success: false,
      message: "Missing or invalid webhook event ID.",
    });
  }

  let claimed = false;

  try {
    const payload = JSON.parse(req.body.toString("utf8"));
    const eventType = payload.event;

    if (typeof eventType !== "string" || !eventType) {
      return res.status(400).json({
        success: false,
        message: "Webhook event type is missing.",
      });
    }

    const claim = await claimWebhookEvent({
      eventId,
      eventType,
      payload,
    });

    if (claim.alreadyProcessed) {
      return res.status(200).json({
        success: true,
        message: "Webhook event already processed.",
      });
    }

    if (claim.busy) {
      // Non-2xx asks the provider to retry later.
      return res.status(503).json({
        success: false,
        message: "Webhook event is currently being processed.",
      });
    }

    claimed = true;

    if (eventType === "payment.captured") {
      const providerPayment = payload.payload?.payment?.entity;
      const memberPayment = providerPayment?.order_id ? await prisma.payment.findFirst({ where: { razorpayOrderId: providerPayment.order_id }, select: { id: true } }) : null;
      if (memberPayment) await processCapturedPayment(providerPayment);
      else await processCapturedPlatformPayment(providerPayment);
    } else if (eventType === "payment.failed") {
      const providerPayment = payload.payload?.payment?.entity;
      const memberPayment = providerPayment?.order_id ? await prisma.payment.findFirst({ where: { razorpayOrderId: providerPayment.order_id }, select: { id: true } }) : null;
      if (memberPayment) await processFailedPayment(providerPayment);
      else await processFailedPlatformPayment(providerPayment);
    } else if (eventType === "payment.refunded") {
      const providerPayment = payload.payload?.payment?.entity;
      const memberPayment = providerPayment?.id ? await prisma.payment.findFirst({ where: { razorpayPaymentId: providerPayment.id }, select: { id: true } }) : null;
      if (memberPayment) await processRefundedPayment(providerPayment);
      else await processPlatformRefundedPayment(providerPayment);
    } else if (eventType === "transfer.processed") {
      await processTransferEvent(payload.payload?.transfer?.entity, "processed");
    } else if (eventType === "transfer.failed") {
      await processTransferEvent(payload.payload?.transfer?.entity, "failed");
    } else if (eventType === "transfer.reversed") {
      await processTransferEvent(payload.payload?.transfer?.entity, "reversed");
    }

    await prisma.paymentWebhookEvent.updateMany({
      where: {
        razorpayEventId: eventId,
        processingStatus: "processing",
      },
      data: {
        processingStatus: "processed",
        processedAt: new Date(),
        processingStartedAt: null,
        lastError: null,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Webhook processed.",
    });
  } catch (error) {
    if (claimed) {
      await prisma.paymentWebhookEvent.updateMany({
        where: {
          razorpayEventId: eventId,
          processingStatus: "processing",
        },
        data: {
          processingStatus: "failed",
          processingStartedAt: null,
          lastError: getSafeErrorCode(error),
        },
      }).catch(() => {});
    }

    return res.status(500).json({
      success: false,
      message: "Webhook processing failed.",
    });
  }
};

module.exports = {
  handleRazorpayWebhook,
  verifyWebhookSignature,
  claimWebhookEvent,
};
