const { prisma } = require("../config/prisma");
const notifications = require("./notificationService");
const { enqueueEmail } = require("./emailDeliveryQueue");

const gymBrand = (gym) => ({
  gymName: gym.gymName,
  primaryColor: gym.websiteSettings?.primaryColor,
});

const queueMemberEmail = async ({ gymId, userId, gym, to, templateKey, dedupeKey, subject, heading, paragraphs, href }) => {
  const preference = await prisma.notificationPreference.findUnique({
    where: { gymId_userId: { gymId, userId } },
    select: { emailEnabled: true, disabledCategories: true },
  });
  if (preference?.emailEnabled === false) return { status: "skipped" };
  return enqueueEmail({
    gymId, templateKey, idempotencyKey: dedupeKey,
    message: { to, subject, heading, paragraphs, actionUrl: href, actionLabel: href ? "Open Fitness Sphere" : undefined, portal: "MEMBER COMMUNICATION", gymBrand: gymBrand(gym) },
  });
};

const notifyMember = async ({ gymId, memberId, category, title, preview, href, dedupeKey, templateKey, subject, heading, paragraphs, sendEmail = true }) => {
  const member = await prisma.member.findFirst({
    where: { id: memberId, gymId },
    select: { id: true, userId: true, user: { select: { id: true, email: true, status: true } }, gym: { select: { id: true, gymName: true, websiteSettings: true } } },
  });
  if (!member || member.user.status !== "active") return { notification: false, email: "skipped" };
  const notification = await notifications.createForUser({ gymId, userId: member.userId, category, title, preview, href, dedupeKey });
  const email = sendEmail && member.user.email
    ? await queueMemberEmail({ gymId, userId: member.userId, gym: member.gym, to: member.user.email, templateKey, dedupeKey: `${dedupeKey || `notification:${memberId}`}:email`, subject, heading, paragraphs, href })
    : { status: "skipped" };
  return { notification, email: email.status };
};

const notifyGymTeam = async ({ gymId, category, title, preview, href, dedupeKey, templateKey, subject, heading, paragraphs, sendEmail = true }) => {
  const [gym, owners] = await Promise.all([
    prisma.gym.findUnique({ where: { id: gymId }, select: { gymName: true, websiteSettings: true } }),
    prisma.user.findMany({ where: { gymId, status: "active", role: { in: ["GYM_OWNER", "GYM_STAFF"] } }, select: { id: true, email: true, role: true } }),
  ]);
  if (!gym) return { notifications: 0, emails: [] };
  const created = await notifications.createForGym({ gymId, roles: ["GYM_OWNER", "GYM_STAFF"], category, title, preview, href, dedupeKey });
  const emails = [];
  if (sendEmail) {
    for (const user of owners) {
      if (!user.email) continue;
      const preference = await prisma.notificationPreference.findUnique({ where: { gymId_userId: { gymId, userId: user.id } }, select: { emailEnabled: true } });
      if (preference?.emailEnabled === false) continue;
      emails.push(await enqueueEmail({
        gymId, templateKey, idempotencyKey: `${dedupeKey || `${templateKey}:${gymId}`}:email:${user.id}`.slice(0, 180),
        message: { to: user.email, subject, heading, paragraphs, actionUrl: href, actionLabel: href ? "Open Fitness Sphere" : undefined, portal: "GYM OWNER PORTAL", gymBrand: gymBrand(gym) },
      }));
    }
  }
  return { notifications: created, emails: emails.map(({ status }) => status) };
};

const notifyPlatform = async ({ category = "billing", title, preview, href, dedupeKey, templateKey, subject, heading, paragraphs }) => {
  const admins = await prisma.platformAdmin.findMany({ where: { isActive: true }, select: { id: true, email: true } });
  const created = await notifications.createForPlatformAdmins({ category, title, preview, href, dedupeKey });
  const emails = [];
  for (const admin of admins) {
    if (!admin.email) continue;
    const preference = await prisma.notificationPreference.findUnique({ where: { platformAdminId: admin.id }, select: { emailEnabled: true } });
    if (preference?.emailEnabled === false) continue;
    emails.push(await enqueueEmail({
      templateKey, idempotencyKey: `${dedupeKey || `${templateKey}:platform`}:email:${admin.id}`.slice(0, 180),
      message: { to: admin.email, subject, heading, paragraphs, actionUrl: href, actionLabel: href ? "Open Admin Portal" : undefined, portal: "FITNESS SPHERE ADMIN PORTAL" },
    }));
  }
  return { notifications: created, emails: emails.map(({ status }) => status) };
};

const notifyMemberPayment = async (paymentId, event = "success") => {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true, gymId: true, memberId: true, amount: true, currency: true, status: true, method: true, receipt: true, razorpayPaymentId: true, refundAmount: true, plan: { select: { name: true } } } });
  if (!payment) return { notification: false, email: "skipped" };
  const success = event === "success";
  const refunded = event === "refund";
  return notifyMember({
    gymId: payment.gymId, memberId: payment.memberId, category: "payment",
    title: success ? "Payment received" : refunded ? "Payment refund recorded" : "Payment failed",
    preview: success ? "Your gym payment has been recorded." : refunded ? "A refund update is available for your gym payment." : "Your gym payment did not complete.",
    href: "/member/payments", dedupeKey: `payment-${event}:${payment.id}:${event === "refund" ? Number(payment.refundAmount || 0) : "once"}`,
    templateKey: `payment.${event}`, subject: success ? "Gym payment receipt" : refunded ? "Gym payment refund update" : "Gym payment failed",
    heading: success ? "Payment received" : refunded ? "Refund update" : "Payment not completed",
    paragraphs: [success
      ? `We recorded your ${payment.plan.name} payment of INR ${Number(payment.amount).toFixed(2)} by ${payment.method || "your selected method"}. Receipt: ${payment.receipt || payment.id}.`
      : refunded
        ? `A refund of INR ${Number(payment.refundAmount || payment.amount).toFixed(2)} was recorded for your ${payment.plan.name} payment.`
        : `Your ${payment.plan.name} payment of INR ${Number(payment.amount).toFixed(2)} did not complete. Contact your gym if you need help.`],
  });
};

module.exports = { notifyMember, notifyGymTeam, notifyPlatform, notifyMemberPayment };
