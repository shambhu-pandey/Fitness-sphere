const hasSaasSubscriptionAccess = (subscription, now = new Date()) => {
  if (!subscription) return false;
  const timestamp = now.getTime();
  const isFuture = (value) => value && new Date(value).getTime() >= timestamp;

  if (subscription.status === "trialing") {
    return isFuture(subscription.trialEndAt) ||
      isFuture(subscription.gracePeriodEndAt);
  }
  if (subscription.status === "active") {
    return !subscription.currentPeriodEnd ||
      isFuture(subscription.currentPeriodEnd);
  }
  if (subscription.status === "past_due") {
    return isFuture(subscription.gracePeriodEndAt);
  }
  if (subscription.status === "cancelled") {
    return isFuture(subscription.currentPeriodEnd);
  }
  return false;
};

const hasGymAccess = (gym, now = new Date()) =>
  gym?.status === "active" &&
  hasSaasSubscriptionAccess(gym.saasSubscription, now);

module.exports = { hasGymAccess, hasSaasSubscriptionAccess };
