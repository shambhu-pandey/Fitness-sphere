const crypto = require("crypto");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const {
  getRazorpay,
  getRazorpayKeyId,
  isRazorpayConfigured,
  calculatePlatformFee,
} = require("../config/razorpay");

const {
  createOrderSchema,
  verifyPaymentSchema,
  offlinePaymentSchema,
  refundPaymentSchema,
} = require("../validators/paymentValidator");

const idPattern = /^[0-9a-f]{24}$/i;

const addDuration = (startDate, value, unit) => {
  const endDate = new Date(startDate);

  if (unit === "days") {
    endDate.setUTCDate(endDate.getUTCDate() + value);
  } else {
    const originalDay = endDate.getUTCDate();
    endDate.setUTCDate(1);
    endDate.setUTCMonth(endDate.getUTCMonth() + value);

    const lastDay = new Date(
      Date.UTC(
        endDate.getUTCFullYear(),
        endDate.getUTCMonth() + 1,
        0
      )
    ).getUTCDate();

    endDate.setUTCDate(Math.min(originalDay, lastDay));
  }

  // Membership end date is inclusive.
  endDate.setUTCMilliseconds(endDate.getUTCMilliseconds() - 1);
  return endDate;
};

const verifySignature = (orderId, paymentId, signature) => {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();

  let received;
  try {
    received = Buffer.from(signature, "hex");
  } catch {
    return false;
  }

  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
};

const mapPaymentMethod = (method) => {
  if (method === "upi" || method === "card" || method === "cash") return method;
  return null;
};

const paymentAccountForGym = (gymId) => prisma.gymPaymentAccount.findUnique({
  where: { gymId },
  select: { id: true, gymId: true, provider: true, razorpayAccountId: true, status: true, requestedAt: true, verifiedAt: true, rejectionReason: true, updatedAt: true },
});

const requireActivePaymentAccount = async (gymId) => {
  const account = await paymentAccountForGym(gymId);
  if (!account || account.status !== "active" || !account.razorpayAccountId) {
    const error = new Error("Gym Razorpay account onboarding is not active.");
    error.code = "GYM_PAYMENT_ACCOUNT_NOT_ACTIVE";
    error.account = account;
    throw error;
  }
  return account;
};

const findOpenMemberPayment = (gymId, memberId, planId, membershipId) => prisma.payment.findFirst({
  where: {
    gymId,
    memberId,
    planId,
    status: { in: ["created", "authorized"] },
    membershipId: membershipId || null,
  },
  select: { id: true, status: true, provider: true, razorpayOrderId: true },
});


const recordCapturedPayment = async (paymentId, providerPayment) => {
  return prisma.$transaction(async (tx) => {
    if (
      !providerPayment ||
      providerPayment.status !== "captured" ||
      !providerPayment.id ||
      !providerPayment.order_id
    ) {
      return { error: "PAYMENT_NOT_CAPTURED" };
    }

    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
    });

    if (!payment) {
      return { error: "PAYMENT_NOT_FOUND" };
    }

    // Never overwrite a refunded payment.
    if (
      payment.status === "refunded" ||
      payment.status === "partially_refunded"
    ) {
      return { error: "PAYMENT_ALREADY_REFUNDED" };
    }

    // Prevent a different provider payment from replacing the existing one.
    if (
      payment.razorpayPaymentId &&
      payment.razorpayPaymentId !== providerPayment.id
    ) {
      return { error: "PAYMENT_ID_MISMATCH" };
    }

    // Verify order, amount and currency.
    if (
      providerPayment.amount !==
        Math.round(Number(payment.amount) * 100) ||
      providerPayment.currency !== payment.currency ||
      providerPayment.order_id !== payment.razorpayOrderId
    ) {
      return { error: "PAYMENT_DETAILS_MISMATCH" };
    }

    const metadata =
      payment.metadata &&
      typeof payment.metadata === "object" &&
      !Array.isArray(payment.metadata)
        ? payment.metadata
        : {};

    const paidAt =
      Number.isFinite(Number(providerPayment.created_at)) &&
      Number(providerPayment.created_at) > 0
        ? new Date(Number(providerPayment.created_at) * 1000)
        : payment.paidAt || new Date();

    // Preserve existing activation state.
    // Do not reset needs_review when the payment is retried.
    const membershipActivationStatus = payment.membershipId
      ? "activated"
      : metadata.membershipActivationStatus || "pending";

    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "captured",
        method: mapPaymentMethod(providerPayment.method),
        razorpayPaymentId: providerPayment.id,
        paidAt,
        ...(providerPayment.transfer_id ? {
          razorpayTransferId: providerPayment.transfer_id,
          transferStatus: "processed",
        } : {}),
        metadata: {
          ...metadata,
          providerMethod: providerPayment.method || null,
          membershipActivationStatus,
          activationErrorCode: payment.membershipId
            ? null
            : metadata.activationErrorCode || null,
        },
      },
    });

    return {
      payment: updatedPayment,
      alreadyCaptured: payment.status === "captured",
      alreadyActivated: Boolean(payment.membershipId),
    };
  });
};

const activateMembershipWithRetry = async (
  paymentId,
  providerPayment,
  maxAttempts = 3
) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await activateMembershipForPayment(
        paymentId,
        providerPayment
      );

      return result;
    } catch (error) {
      if (error.code !== "P2034" || attempt === maxAttempts) {
        throw error;
      }

      await new Promise((resolve) =>
        setTimeout(resolve, attempt * 150)
      );
    }
  }

  return { error: "ACTIVATION_RETRY_EXHAUSTED" };
};



const activateMembershipForPayment = async (
  paymentId,
  providerPayment
) => {
  // Read immutable lock identifiers before opening the transaction.
  const lockTarget = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      gymId: true,
      memberId: true,
    },
  });

  if (!lockTarget) {
    return { error: "PAYMENT_NOT_FOUND" };
  }

  const lockKey = `${lockTarget.gymId}:${lockTarget.memberId}`;

  return prisma.$transaction(
    async (tx) => {
      // Serialize membership activation for this gym member.
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${lockKey}, 0)
        )::text AS locked
      `;

      // Read payment only after acquiring the lock.
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
      });

      if (!payment) {
        return { error: "PAYMENT_NOT_FOUND" };
      }

      const metadata =
        payment.metadata &&
        typeof payment.metadata === "object" &&
        !Array.isArray(payment.metadata)
          ? payment.metadata
          : {};

      const markNeedsReview = async (code) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            metadata: {
              ...metadata,
              membershipActivationStatus: "needs_review",
              activationErrorCode: code,
            },
          },
        });

        return { error: code };
      };

      if (payment.status !== "captured") {
        return { error: "PAYMENT_NOT_CAPTURED" };
      }

      const paymentReferenceMatches = payment.provider === "manual"
        ? providerPayment?.id === `manual:${payment.id}`
        : Boolean(providerPayment?.id) && payment.razorpayPaymentId === providerPayment.id;

      if (!paymentReferenceMatches) {
        return markNeedsReview("PAYMENT_ID_MISMATCH");
      }

      // Idempotency: return the existing membership.
      if (payment.membershipId) {
        const existingMembership = await tx.membership.findFirst({
          where: {
            id: payment.membershipId,
            gymId: payment.gymId,
            memberId: payment.memberId,
          },
          include: {
            plan: true,
          },
        });

        if (!existingMembership) {
          return markNeedsReview(
            "MEMBERSHIP_RECORD_INCONSISTENT"
          );
        }

        return {
          alreadyProcessed: true,
          membership: existingMembership,
          payment,
        };
      }

      const member = await tx.member.findFirst({
        where: {
          id: payment.memberId,
          gymId: payment.gymId,
          status: "active",
          user: {
            is: {
              gymId: payment.gymId,
              role: "GYM_MEMBER",
              status: "active",
            },
          },
        },
        select: { id: true },
      });

      if (!member) {
        return markNeedsReview("MEMBER_INACTIVE");
      }

      const plan = await tx.membershipPlan.findFirst({
        where: {
          id: payment.planId,
          gymId: payment.gymId,
        },
      });

      if (!plan) {
        return markNeedsReview("PLAN_NOT_FOUND");
      }

      const purpose = metadata.purpose || "new";

      let startDate = metadata.startDate
        ? new Date(metadata.startDate)
        : new Date();

      if (Number.isNaN(startDate.getTime())) {
        return markNeedsReview("INVALID_START_DATE");
      }

      const portalRequestId = typeof metadata.memberPortalRequestId === "string" ? metadata.memberPortalRequestId : null;
      let portalRequest = null;
      if (portalRequestId) {
        portalRequest = await tx.memberPortalRequest.findFirst({
          where: { id: portalRequestId, gymId: payment.gymId, memberId: payment.memberId, requestedPlanId: payment.planId, status: "approved" },
        });
        const expectedType = purpose === "renewal" ? "renewal" : purpose === "upgrade" ? "upgrade" : "purchase";
        if (!portalRequest || portalRequest.requestType !== expectedType || (purpose !== "new" && portalRequest.currentMembershipId !== metadata.membershipId)) {
          return markNeedsReview("MEMBERSHIP_REQUEST_NOT_APPROVED");
        }
      }

      if (purpose === "renewal" || purpose === "upgrade") {
        const previous = metadata.membershipId
          ? await tx.membership.findFirst({
              where: {
                id: metadata.membershipId,
                gymId: payment.gymId,
                memberId: payment.memberId,
              },
            })
          : null;

        if (!previous || previous.status === "cancelled") {
          return markNeedsReview(
            "PREVIOUS_MEMBERSHIP_NOT_FOUND"
          );
        }

        if (
          purpose === "renewal" &&
          previous.status === "active" &&
          previous.endDate >= startDate
        ) {
          startDate = new Date(
            previous.endDate.getTime() + 1
          );
        }
      }

      const endDate = addDuration(
        startDate,
        plan.durationValue,
        plan.durationUnit
      );

      const overlap = await tx.membership.findFirst({
        where: {
          gymId: payment.gymId,
          memberId: payment.memberId,
          status: "active",
          startDate: { lte: endDate },
          endDate: { gte: startDate },
          ...(purpose === "upgrade" ? { id: { not: metadata.membershipId } } : {}),
        },
        select: { id: true },
      });

      if (overlap) {
        return markNeedsReview("OVERLAPPING_MEMBERSHIP");
      }

      if (purpose === "upgrade") {
        const updatedCurrent = await tx.membership.updateMany({
          where: { id: metadata.membershipId, gymId: payment.gymId, memberId: payment.memberId, status: "active", endDate: { gte: new Date() } },
          data: { status: "cancelled" },
        });
        if (!updatedCurrent.count) return markNeedsReview("UPGRADE_MEMBERSHIP_NOT_ACTIVE");
      }

      const membership = await tx.membership.create({
        data: {
          id: generateObjectId(),
          gymId: payment.gymId,
          memberId: payment.memberId,
          planId: payment.planId,
          startDate,
          endDate,
          price: payment.amount,
          notes:
            typeof metadata.notes === "string"
              ? metadata.notes
              : "",
          status: "active",
        },
        include: {
          member: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  phone: true,
                },
              },
            },
          },
          plan: true,
        },
      });

      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          membershipId: membership.id,
          metadata: {
            ...metadata,
            membershipActivationStatus: "activated",
            activationErrorCode: null,
            providerMethod: providerPayment.method || null,
          },
        },
      });

      if (portalRequest) {
        await tx.memberPortalRequest.updateMany({
          where: { id: portalRequest.id, gymId: payment.gymId, memberId: payment.memberId, status: "approved" },
          data: { status: "completed", completedAt: new Date() },
        });
      }

      return {
        membership,
        payment: updatedPayment,
      };
    },
    {
      isolationLevel: "Serializable",
    }
  );
};



const createOrder = async (req, res, next) => {
  try {
    if (!isRazorpayConfigured) {
      return res.status(503).json({
        success: false,
        message: "Online payments are not configured.",
      });
    }

    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment details.",
        errors: parsed.error.flatten(),
      });
    }

    const {
      memberId,
      planId,
      purpose,
      membershipId,
      startDate,
      notes,
    } = parsed.data;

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

    const existingPayment = await prisma.payment.findUnique({
      where: { idempotencyKey },
    });

    if (existingPayment) {
      const existingMetadata = existingPayment.metadata && typeof existingPayment.metadata === "object" && !Array.isArray(existingPayment.metadata) ? existingPayment.metadata : {};
      if (existingPayment.gymId !== req.gym.id || (req.memberPortalRequestId && (existingPayment.memberId !== memberId || existingMetadata.memberPortalRequestId !== req.memberPortalRequestId))) {
        return res.status(409).json({
          success: false,
          message: "Idempotency key conflict.",
        });
      }

      if (existingPayment.status !== "created") {
        return res.status(409).json({
          success: false,
          message: "This payment request has already been processed.",
        });
      }

      return res.json({
  success: true,
  reused: true,
  paymentId: existingPayment.id,
  order: {
    id: existingPayment.razorpayOrderId,
    amount: Math.round(Number(existingPayment.amount) * 100),
    currency: existingPayment.currency,
  },
  keyId: getRazorpayKeyId(),
});
    }

    const member = await prisma.member.findFirst({
      where: {
        id: memberId,
        gymId: req.gym.id,
        status: "active",
        user: {
          is: {
            gymId: req.gym.id,
            role: "GYM_MEMBER",
            status: "active",
          },
        },
      },
      select: { id: true },
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Active member not found.",
      });
    }

    const plan = await prisma.membershipPlan.findFirst({
      where: {
        id: planId,
        gymId: req.gym.id,
        status: "active",
      },
    });

    if (!plan) {
      return res.status(404).json({
        success: false,
        message: "Active membership plan not found.",
      });
    }

    if (purpose === "renewal") {
      const previous = await prisma.membership.findFirst({
        where: {
          id: membershipId,
          gymId: req.gym.id,
          memberId,
        },
      });

      if (!previous || previous.status === "cancelled") {
        return res.status(404).json({
          success: false,
          message: "Renewable membership not found.",
        });
      }
    }

    const [openPayment, openRequestPayment] = await Promise.all([
      findOpenMemberPayment(req.gym.id, memberId, planId, membershipId),
      req.memberPortalRequestId ? prisma.payment.findFirst({ where: { gymId: req.gym.id, memberId, status: { in: ["created", "authorized", "captured"] }, metadata: { path: ["memberPortalRequestId"], equals: req.memberPortalRequestId } }, select: { id: true, status: true, razorpayOrderId: true, amount: true, currency: true } }) : null,
    ]);
    if (openRequestPayment?.status === "created") {
      return res.json({
        success: true,
        reused: true,
        paymentId: openRequestPayment.id,
        order: { id: openRequestPayment.razorpayOrderId, amount: Math.round(Number(openRequestPayment.amount) * 100), currency: openRequestPayment.currency },
        keyId: getRazorpayKeyId(),
      });
    }
    if (openPayment || openRequestPayment) {
      return res.status(409).json({
        success: false,
        code: "PAYMENT_ALREADY_IN_PROGRESS",
        message: "This member already has a payment in progress for the selected membership.",
      });
    }

    let paymentAccount;
    try {
      paymentAccount = await requireActivePaymentAccount(req.gym.id);
    } catch (accountError) {
      if (accountError.code === "GYM_PAYMENT_ACCOUNT_NOT_ACTIVE") {
        return res.status(409).json({
          success: false,
          code: accountError.code,
          message: "Online member payments are unavailable until this gym's Razorpay account is verified.",
          accountStatus: accountError.account?.status || "not_started",
        });
      }
      throw accountError;
    }

    const amount = Number(plan.price);
    const platformFeeAmount = calculatePlatformFee(amount);
    const gymAmount = Number((amount - platformFeeAmount).toFixed(2));
    const amountPaise = Math.round(amount * 100);
    const gymAmountPaise = Math.round(gymAmount * 100);

    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      return res.status(400).json({
        success: false,
        message: "The selected plan has an invalid price.",
      });
    }

    const paymentId = generateObjectId();
    const receipt = `gym_${paymentId}`;

    const order = await getRazorpay().orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt,
      notes: {
        gymId: req.gym.id,
        paymentId,
      },
      transfers: [{
        account: paymentAccount.razorpayAccountId,
        amount: gymAmountPaise,
        currency: "INR",
        on_hold: false,
        notes: { gymId: req.gym.id, paymentId },
      }],
    });

    const payment = await prisma.payment.create({
      data: {
        id: paymentId,
        gymId: req.gym.id,
        memberId,
        planId,
        provider: "razorpay",
        status: "created",
        amount: plan.price,
        currency: "INR",
        razorpayOrderId: order.id,
        idempotencyKey,
        receipt,
        platformFeeAmount,
        gymAmount,
        transferStatus: "pending",
        metadata: {
          purpose,
          membershipId: membershipId || null,
          memberPortalRequestId: req.memberPortalRequestId || null,
          startDate: startDate ? startDate.toISOString() : null,
          notes: notes || "",
          createdBy: req.user.id,
        },
      },
    });

  return res.status(201).json({
  success: true,
  paymentId: payment.id,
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
        message: "This payment request already exists. Please retry.",
      });
    }
    return next(error);
  }
};

const verifyPayment = async (req, res, next) => {
  try {
    const parsed = verifyPaymentSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment verification details.",
      });
    }

    const {
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = parsed.data;

    const payment = await prisma.payment.findFirst({
      where: {
        gymId: req.gym.id,
        razorpayOrderId: orderId,
        ...(req.paymentMemberId ? { memberId: req.paymentMemberId } : {}),
      },
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment order not found.",
      });
    }

    if (!verifySignature(orderId, paymentId, signature)) {
      return res.status(400).json({
        success: false,
        message: "Payment signature verification failed.",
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
        message: "Payment details do not match the order.",
      });
    }

    if (providerPayment.status !== "captured") {
      return res.status(409).json({
        success: false,
        message: "Payment has not been captured yet.",
        paymentStatus: providerPayment.status,
      });
    }

  const captured = await recordCapturedPayment(
  payment.id,
  providerPayment
);

if (captured.error) {
  return res.status(409).json({
    success: false,
    message: "Payment could not be recorded. Please contact support.",
    code: captured.error,
  });
}

const result = await activateMembershipWithRetry(
  payment.id,
  providerPayment
);

    if (result.error) {
      return res.status(409).json({
        success: false,
        message: "Payment was received, but membership activation needs attention.",
        code: result.error,
      });
    }

    return res.json({
      success: true,
      message: result.alreadyProcessed
        ? "Payment was already verified."
        : "Payment verified and membership activated.",
      payment: {
        id: result.payment.id,
        status: result.payment.status,
        amount: Number(result.payment.amount),
        currency: result.payment.currency,
      },
      membership: result.membership,
    });
  } catch (error) {
    return next(error);
  }
};

const resolveMemberForUser = async (req) => prisma.member.findFirst({
  where: {
    gymId: req.gym.id,
    userId: req.user.id,
    status: "active",
    user: { is: { gymId: req.gym.id, id: req.user.id, role: "GYM_MEMBER", status: "active" } },
  },
  select: { id: true },
});

const prepareApprovedMemberRequest = async (req) => {
  const member = req.member?.id ? req.member : await resolveMemberForUser(req);
  if (!member) return { error: "MEMBER_NOT_FOUND" };
  const requestId = req.params.id || req.body?.requestId;
  if (!idPattern.test(String(requestId || ""))) return { error: "REQUEST_NOT_FOUND" };
  const request = await prisma.memberPortalRequest.findFirst({
    where: { id: requestId, gymId: req.gym.id, memberId: member.id, status: "approved" },
    include: { requestedPlan: { select: { id: true, status: true, isPublic: true } }, currentMembership: { select: { id: true, status: true, endDate: true } } },
  });
  if (!request || request.requestedPlan.status !== "active" || !request.requestedPlan.isPublic) return { error: "REQUEST_NOT_APPROVED" };
  if (request.requestType === "purchase") {
    const active = await prisma.membership.findFirst({ where: { gymId: req.gym.id, memberId: member.id, status: "active", endDate: { gte: new Date() } }, select: { id: true } });
    if (active) return { error: "ACTIVE_MEMBERSHIP_EXISTS" };
  }
  if (request.requestType === "renewal" && (!request.currentMembership || request.currentMembership.status === "cancelled")) return { error: "CURRENT_MEMBERSHIP_NOT_FOUND" };
  if (request.requestType === "upgrade" && (!request.currentMembership || request.currentMembership.status !== "active" || request.currentMembership.endDate < new Date())) return { error: "CURRENT_MEMBERSHIP_NOT_ACTIVE" };
  req.memberPortalRequestId = request.id;
  req.body = {
    memberId: member.id,
    planId: request.requestedPlanId,
    purpose: request.requestType === "purchase" ? "new" : request.requestType,
    ...(request.currentMembershipId ? { membershipId: request.currentMembershipId } : {}),
    notes: request.message || "",
  };
  return { member };
};

const createMemberOrderForRequest = async (req, res, next) => {
  try {
    if (req.user.role !== "GYM_MEMBER") return res.status(403).json({ success: false, message: "This endpoint is only for gym members." });
    const result = await prepareApprovedMemberRequest(req);
    if (result.error === "MEMBER_NOT_FOUND") return res.status(404).json({ success: false, message: "Active member profile not found." });
    if (result.error === "REQUEST_NOT_FOUND") return res.status(404).json({ success: false, message: "Approved membership request not found." });
    if (result.error === "ACTIVE_MEMBERSHIP_EXISTS") return res.status(409).json({ success: false, message: "An active membership already exists." });
    if (result.error === "CURRENT_MEMBERSHIP_NOT_FOUND") return res.status(404).json({ success: false, message: "Membership not found." });
    if (result.error === "CURRENT_MEMBERSHIP_NOT_ACTIVE") return res.status(409).json({ success: false, message: "Only an active membership can be upgraded." });
    if (result.error) return res.status(409).json({ success: false, message: "This membership request is not approved or its plan is unavailable." });
    return createOrder(req, res, next);
  } catch (error) { return next(error); }
};

const createMemberOrder = async (req, res, next) => {
  try {
    if (req.user.role !== "GYM_MEMBER") {
      return res.status(403).json({ success: false, message: "This endpoint is only for gym members." });
    }
    const result = await prepareApprovedMemberRequest(req);
    if (result.error) return res.status(result.error === "MEMBER_NOT_FOUND" || result.error === "REQUEST_NOT_FOUND" ? 404 : 409).json({ success: false, message: "An approved membership request is required before payment." });
    return createOrder(req, res, next);
  } catch (error) {
    return next(error);
  }
};

const verifyMemberPayment = async (req, res, next) => {
  try {
    if (req.user.role !== "GYM_MEMBER") {
      return res.status(403).json({ success: false, message: "This endpoint is only for gym members." });
    }
    const member = await resolveMemberForUser(req);
    if (!member) return res.status(404).json({ success: false, message: "Active member profile not found." });
    req.paymentMemberId = member.id;
    return verifyPayment(req, res, next);
  } catch (error) {
    return next(error);
  }
};

const recordManualCapturedPayment = async (paymentId, approverId, approvalNotes) => {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return { error: "PAYMENT_NOT_FOUND" };
    if (payment.provider !== "manual") return { error: "PAYMENT_PROVIDER_MISMATCH" };
    if (payment.status === "captured") return { payment, alreadyCaptured: true };
    if (payment.status !== "created") return { error: "PAYMENT_ALREADY_PROCESSED" };
    const metadata = payment.metadata && typeof payment.metadata === "object" && !Array.isArray(payment.metadata) ? payment.metadata : {};
    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "captured",
        paidAt: new Date(),
        offlineApprovedAt: new Date(),
        offlineApprovedBy: approverId,
        metadata: {
          ...metadata,
          offlineApprovalStatus: "approved",
          offlineApprovalNotes: approvalNotes || null,
          membershipActivationStatus: payment.membershipId ? "activated" : "pending",
        },
      },
    });
    return { payment: updated, alreadyCaptured: false };
  });
};

const createOfflinePayment = async (req, res, next) => {
  try {
    const parsed = offlinePaymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid offline payment details.", errors: parsed.error.flatten() });
    const idempotencyKey = req.get("Idempotency-Key");
    if (!idempotencyKey || idempotencyKey.length > 100 || !/^[a-zA-Z0-9._:-]+$/.test(idempotencyKey)) {
      return res.status(400).json({ success: false, message: "A valid Idempotency-Key header is required." });
    }
    const { memberId, planId, method, purpose, membershipId, startDate, notes } = parsed.data;
    const existing = await prisma.payment.findUnique({ where: { idempotencyKey } });
    if (existing) {
      if (existing.gymId !== req.gym.id) return res.status(409).json({ success: false, message: "Idempotency key conflict." });
      return res.status(200).json({ success: true, reused: true, payment: { ...existing, amount: Number(existing.amount) } });
    }
    const member = await prisma.member.findFirst({ where: { id: memberId, gymId: req.gym.id, status: "active", user: { is: { gymId: req.gym.id, role: "GYM_MEMBER", status: "active" } } }, select: { id: true } });
    if (!member) return res.status(404).json({ success: false, message: "Active member not found." });
    const plan = await prisma.membershipPlan.findFirst({ where: { id: planId, gymId: req.gym.id, status: "active" } });
    if (!plan) return res.status(404).json({ success: false, message: "Active membership plan not found." });
    if (purpose === "renewal") {
      const previous = await prisma.membership.findFirst({ where: { id: membershipId, gymId: req.gym.id, memberId } });
      if (!previous || previous.status === "cancelled") return res.status(404).json({ success: false, message: "Renewable membership not found." });
    }
    const openPayment = await findOpenMemberPayment(req.gym.id, memberId, planId, membershipId);
    if (openPayment) return res.status(409).json({ success: false, code: "PAYMENT_ALREADY_IN_PROGRESS", message: "This member already has a payment in progress for the selected membership." });
    const amount = Number(plan.price);
    if (!Number.isSafeInteger(Math.round(amount * 100)) || amount <= 0) return res.status(400).json({ success: false, message: "The selected plan has an invalid price." });
    const payment = await prisma.payment.create({
      data: {
        id: generateObjectId(), gymId: req.gym.id, memberId, planId, provider: "manual", method, status: "created", amount, currency: "INR", idempotencyKey,
        receipt: `gym_manual_${generateObjectId()}`, platformFeeAmount: 0, gymAmount: amount,
        metadata: { purpose, membershipId: membershipId || null, startDate: startDate ? startDate.toISOString() : null, notes: notes || "", offlineApprovalStatus: "pending", createdBy: req.user.id },
      },
    });
    return res.status(201).json({ success: true, message: "Offline payment recorded and awaiting approval.", payment: { ...payment, amount: Number(payment.amount) } });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ success: false, message: "This offline payment request already exists." });
    return next(error);
  }
};

const approveOfflinePayment = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Payment not found." });
    const payment = await prisma.payment.findFirst({ where: { id: req.params.id, gymId: req.gym.id } });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
    const captured = await recordManualCapturedPayment(payment.id, req.user.id, req.body?.notes);
    if (captured.error === "PAYMENT_ALREADY_PROCESSED") return res.status(409).json({ success: false, message: "This payment has already been processed." });
    if (captured.error) return res.status(409).json({ success: false, message: "This payment cannot be approved.", code: captured.error });
    const activation = await activateMembershipWithRetry(payment.id, { id: `manual:${payment.id}`, method: payment.method });
    if (activation.error) return res.status(409).json({ success: false, message: "Payment approved, but membership activation needs attention.", code: activation.error });
    return res.status(200).json({ success: true, message: captured.alreadyCaptured ? "Payment was already approved." : "Offline payment approved and membership activated.", payment: { ...activation.payment, amount: Number(activation.payment.amount) }, membership: activation.membership });
  } catch (error) {
    return next(error);
  }
};

const refundPayment = async (req, res, next) => {
  try {
    const parsed = refundPaymentSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid refund details.", errors: parsed.error.flatten() });
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Payment not found." });
    const payment = await prisma.payment.findFirst({ where: { id: req.params.id, gymId: req.gym.id } });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
    if (payment.provider !== "razorpay" || !payment.razorpayPaymentId) return res.status(409).json({ success: false, message: "Only captured Razorpay payments can be refunded online." });
    if (!["captured", "partially_refunded"].includes(payment.status)) return res.status(409).json({ success: false, message: "This payment is not refundable in its current state." });
    const paid = Number(payment.amount);
    const refunded = Number(payment.refundAmount || 0);
    const amount = parsed.data.amount == null ? Number((paid - refunded).toFixed(2)) : Number(parsed.data.amount.toFixed(2));
    if (!Number.isFinite(amount) || amount <= 0 || amount > paid - refunded) return res.status(400).json({ success: false, message: "Refund amount exceeds the refundable balance." });
    const providerRefund = await getRazorpay().payments.refund(payment.razorpayPaymentId, { amount: Math.round(amount * 100), notes: { gymId: req.gym.id, paymentId: payment.id, reason: parsed.data.reason || "" } });
    const totalRefunded = Number((refunded + amount).toFixed(2));
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.payment.findFirst({ where: { id: payment.id, gymId: req.gym.id } });
      if (!current) return null;
      const metadata = current.metadata && typeof current.metadata === "object" && !Array.isArray(current.metadata) ? current.metadata : {};
      const result = await tx.payment.update({ where: { id: current.id }, data: { status: totalRefunded >= paid ? "refunded" : "partially_refunded", refundAmount: totalRefunded, refundedAt: new Date(), refundReference: providerRefund.id || null, metadata: { ...metadata, refundReason: parsed.data.reason || null, refundedBy: req.user.id } } });
      if (result.status === "refunded" && result.membershipId) await tx.membership.updateMany({ where: { id: result.membershipId, gymId: req.gym.id, status: "active" }, data: { status: "cancelled" } });
      return result;
    });
    return res.status(200).json({ success: true, message: "Refund recorded.", payment: { ...updated, amount: Number(updated.amount), refundAmount: Number(updated.refundAmount || 0) } });
  } catch (error) {
    return next(error);
  }
};

const getPaymentAccount = async (req, res, next) => {
  try {
    const account = await paymentAccountForGym(req.gym.id);
    return res.json({ success: true, account: account || { gymId: req.gym.id, provider: "razorpay", status: "not_started", razorpayAccountId: null } });
  } catch (error) { return next(error); }
};

const requestPaymentAccount = async (req, res, next) => {
  try {
    if (req.user.role !== "GYM_OWNER") return res.status(403).json({ success: false, message: "Only the gym owner can request payment account onboarding." });
    const existing = await paymentAccountForGym(req.gym.id);
    if (existing?.status === "active" && existing.razorpayAccountId) {
      return res.status(409).json({ success: false, message: "This gym's Razorpay account is already active.", account: existing });
    }
    const account = await prisma.gymPaymentAccount.upsert({
      where: { gymId: req.gym.id },
      create: { id: generateObjectId(), gymId: req.gym.id, provider: "razorpay", status: "pending", requestedAt: new Date() },
      update: { status: "pending", requestedAt: new Date(), rejectionReason: null },
    });
    return res.status(200).json({ success: true, message: "Payment account onboarding request submitted. Verification is required before online collection is enabled.", account });
  } catch (error) { return next(error); }
};

const getPayment = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    const payment = await prisma.payment.findFirst({
      where: {
        id: req.params.id,
        gymId: req.gym.id,
      },
      include: {
        member: {
          include: {
            user: {
              select: { id: true, name: true, email: true, phone: true },
            },
          },
        },
        plan: true,
        membership: true,
      },
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    return res.json({
      success: true,
      payment: {
        ...payment,
        amount: Number(payment.amount),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const listPayments = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10)
    );

    const allowedStatuses = [
      "created",
      "authorized",
      "captured",
      "failed",
      "refunded",
      "partially_refunded",
    ];

    const status = req.query.status || "all";
    const search = String(req.query.search || "").trim().slice(0, 100);

    if (status !== "all" && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment status filter.",
      });
    }

    const where = { gymId: req.gym.id };
    if (req.paymentMemberId) where.memberId = req.paymentMemberId;

    if (status !== "all") where.status = status;

    if (search) {
      where.OR = [
        { razorpayOrderId: { contains: search, mode: "insensitive" } },
        { razorpayPaymentId: { contains: search, mode: "insensitive" } },
        {
          member: {
            is: {
              user: {
                is: {
                  name: { contains: search, mode: "insensitive" },
                },
              },
            },
          },
        },
        {
          member: {
            is: {
              memberCode: { contains: search, mode: "insensitive" },
            },
          },
        },
      ];
    }

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        include: {
          member: {
            include: {
              user: {
                select: {
                  name: true,
                  email: true,
                  phone: true,
                },
              },
            },
          },
          plan: {
            select: {
              id: true,
              name: true,
            },
          },
          membership: {
            select: {
              id: true,
              startDate: true,
              endDate: true,
              status: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.payment.count({ where }),
    ]);

    return res.json({
      success: true,
      payments: payments.map((payment) => ({
        ...payment,
        amount: Number(payment.amount),
      })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      limit,
    });
  } catch (error) {
    return next(error);
  }
};

const listMyPayments = async (req, res, next) => {
  try {
    const member = await resolveMemberForUser(req);
    if (!member) return res.status(404).json({ success: false, message: "Active member profile not found." });
    req.paymentMemberId = member.id;
    return listPayments(req, res, next);
  } catch (error) { return next(error); }
};

const getMyPayment = async (req, res, next) => {
  try {
    const member = await resolveMemberForUser(req);
    if (!member) return res.status(404).json({ success: false, message: "Active member profile not found." });
    req.paymentMemberId = member.id;
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Payment not found." });
    const payment = await prisma.payment.findFirst({
      where: { id: req.params.id, gymId: req.gym.id, memberId: member.id },
      include: { plan: true, membership: true },
    });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
    return res.json({ success: true, payment: { ...payment, amount: Number(payment.amount), refundAmount: Number(payment.refundAmount || 0) } });
  } catch (error) { return next(error); }
};

module.exports = {
  createOrder,
  createMemberOrder,
  createMemberOrderForRequest,
  verifyPayment,
  verifyMemberPayment,
  createOfflinePayment,
  approveOfflinePayment,
  refundPayment,
  getPaymentAccount,
  requestPaymentAccount,
  getPayment,
  listPayments,
  listMyPayments,
  getMyPayment,
  verifySignature,
  activateMembershipForPayment,
  recordCapturedPayment,
  activateMembershipWithRetry,
  recordManualCapturedPayment,
};
