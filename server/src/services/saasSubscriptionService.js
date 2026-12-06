const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");

const TRIAL_DAYS = 7;
const GRACE_PERIOD_DAYS = 7;

const addDays = (date, days) => {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
};

const addBillingPeriod = (date, billingCycle) => {
  const result = new Date(date);
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  if (billingCycle === "yearly") {
    result.setUTCFullYear(result.getUTCFullYear() + 1);
  } else {
    result.setUTCMonth(result.getUTCMonth() + 1);
  }
  const lastDay = new Date(Date.UTC(
    result.getUTCFullYear(),
    result.getUTCMonth() + 1,
    0
  )).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDay));
  return result;
};

const ensureSaasSubscription = async (gymId, now = new Date()) => {
  const existing = await prisma.saasSubscription.findUnique({
    where: { gymId },
    include: { plan: true },
  });
  if (existing) return existing;

  const plan = await prisma.saasPlan.findUnique({
    where: { code: "starter" },
  });
  if (!plan || !plan.isActive) {
    throw new Error("The Starter SaaS plan is not configured.");
  }

  const trialEndAt = addDays(now, TRIAL_DAYS);
  try {
    return await prisma.saasSubscription.create({
      data: {
        id: generateObjectId(),
        gymId,
        planId: plan.id,
        billingCycle: "monthly",
        status: "trialing",
        trialStartAt: now,
        trialEndAt,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndAt,
        nextBillingAt: trialEndAt,
        gracePeriodEndAt: addDays(trialEndAt, GRACE_PERIOD_DAYS),
      },
      include: { plan: true },
    });
  } catch (error) {
    if (error.code !== "P2002") throw error;
    const concurrentSubscription = await prisma.saasSubscription.findUnique({
      where: { gymId },
      include: { plan: true },
    });
    if (!concurrentSubscription) throw error;
    return concurrentSubscription;
  }
};

const refreshSaasSubscription = async (gymId, now = new Date()) => {
  let subscription = await ensureSaasSubscription(gymId, now);
  let update;

  if (
    subscription.status === "trialing" &&
    subscription.trialEndAt &&
    subscription.trialEndAt <= now
  ) {
    const gracePeriodEndAt =
      subscription.gracePeriodEndAt ||
      addDays(subscription.trialEndAt, GRACE_PERIOD_DAYS);
    update = {
      status: gracePeriodEndAt <= now ? "suspended" : "past_due",
      gracePeriodEndAt,
    };
  } else if (
    subscription.status === "active" &&
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd <= now
  ) {
    const gracePeriodEndAt =
      subscription.gracePeriodEndAt ||
      addDays(subscription.currentPeriodEnd, GRACE_PERIOD_DAYS);
    update = {
      status: gracePeriodEndAt <= now ? "suspended" : "past_due",
      gracePeriodEndAt,
    };
  } else if (
    (subscription.status === "past_due" &&
      (!subscription.gracePeriodEndAt || subscription.gracePeriodEndAt <= now)) ||
    (subscription.status === "cancelled" &&
      (!subscription.currentPeriodEnd || subscription.currentPeriodEnd <= now))
  ) {
    update = { status: "suspended" };
  }

  if (update) {
    await prisma.saasSubscription.updateMany({
      where: { id: subscription.id, status: subscription.status },
      data: update,
    });
    subscription = await prisma.saasSubscription.findUnique({
      where: { gymId },
      include: { plan: true },
    });
  }

  if (subscription.status === "suspended") {
    await prisma.gym.updateMany({
      where: { id: gymId, status: "active" },
      data: { status: "suspended" },
    });
  }

  return subscription;
};

module.exports = {
  addBillingPeriod,
  addDays,
  ensureSaasSubscription,
  refreshSaasSubscription,
};
