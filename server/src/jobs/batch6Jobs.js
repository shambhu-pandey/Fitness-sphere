const cron = require("node-cron");
const { prisma } = require("../config/prisma");
const { drainEmailQueue, enqueueEmail } = require("../services/emailDeliveryQueue");
const { notifyGymTeam, notifyMember } = require("../services/communicationService");
const { runMembershipExpiryReminders } = require("./membershipExpiryJob");

const parseDays = (name, fallback) => [...new Set(String(process.env[name] || fallback).split(",").map(Number).filter((value) => Number.isInteger(value) && value > 0 && value <= 60))].sort((a, b) => b - a);
const dayKey = (date) => date.toISOString().slice(0, 10).replaceAll("-", "");

const runPendingPaymentReminders = async () => {
  const hours = Math.min(Math.max(Number(process.env.PENDING_PAYMENT_REMINDER_HOURS) || 24, 1), 720);
  const cutoff = new Date(Date.now() - hours * 3600000);
  const rows = await prisma.payment.findMany({
    where: { status: { in: ["created", "failed"] }, createdAt: { lte: cutoff }, member: { is: { status: "active" } } },
    select: { id: true, gymId: true, memberId: true, status: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 300,
  });
  for (const payment of rows) {
    const failed = payment.status === "failed";
    await notifyMember({
      gymId: payment.gymId, memberId: payment.memberId, category: "payment",
      title: failed ? "Payment needs attention" : "Payment is still pending",
      preview: failed ? "Your recent payment did not complete." : "A payment is still waiting for completion.",
      href: "/member/payments", dedupeKey: `member-payment-reminder:${payment.id}`,
      templateKey: failed ? "payment.failed.reminder" : "payment.pending.reminder",
      subject: failed ? "Your gym payment needs attention" : "Your gym payment is still pending",
      heading: failed ? "Payment not completed" : "Payment pending",
      paragraphs: [failed ? "Your recent payment could not be completed." : "Your recent payment is still awaiting completion.", "Open your member portal or contact your gym for help."],
    });
  }
  return rows.length;
};

const notifySubscriptionOwners = async (subscription, { category, title, preview, dedupeKey, subject, heading, paragraphs }) => notifyGymTeam({
  gymId: subscription.gymId, category, title, preview, href: "/admin/subscriptions", dedupeKey,
  templateKey: "saas.subscription.reminder", subject, heading, paragraphs,
});

const runSaasReminders = async () => {
  const now = new Date();
  const trialDays = parseDays("SAAS_TRIAL_REMINDER_DAYS", "7,1");
  const renewalDays = parseDays("SAAS_RENEWAL_REMINDER_DAYS", "3,1");
  const trialRows = trialDays.length ? await prisma.saasSubscription.findMany({
    where: { status: "trialing", trialEndAt: { gt: now, lte: new Date(now.getTime() + trialDays[0] * 86400000) } },
    select: { id: true, gymId: true, trialEndAt: true, plan: { select: { name: true } } }, take: 500,
  }) : [];
  const renewalRows = renewalDays.length ? await prisma.saasSubscription.findMany({
    where: { status: "active", nextBillingAt: { gt: now, lte: new Date(now.getTime() + renewalDays[0] * 86400000) } },
    select: { id: true, gymId: true, nextBillingAt: true, plan: { select: { name: true } } }, take: 500,
  }) : [];
  for (const sub of trialRows) for (const days of trialDays) {
    if (sub.trialEndAt.getTime() > now.getTime() + days * 86400000) continue;
    await notifySubscriptionOwners(sub, {
      category: "billing", title: "SaaS trial ending soon", preview: "Your Fitness Sphere trial is approaching its end date.",
      dedupeKey: `saas-trial:${sub.id}:${days}d`, subject: "Your Fitness Sphere trial is ending soon", heading: "Trial expiry reminder",
      paragraphs: [`Your ${sub.plan.name} Fitness Sphere trial ends on ${sub.trialEndAt.toLocaleDateString("en-IN")}.`, "Review your subscription in the Gym Owner Portal."],
    });
  }
  for (const sub of renewalRows) for (const days of renewalDays) {
    if (sub.nextBillingAt.getTime() > now.getTime() + days * 86400000) continue;
    await notifySubscriptionOwners(sub, {
      category: "billing", title: "SaaS subscription renewal approaching", preview: "Your Fitness Sphere subscription renewal is approaching.",
      dedupeKey: `saas-renewal:${sub.id}:${days}d`, subject: "Fitness Sphere subscription renewal reminder", heading: "Subscription renewal reminder",
      paragraphs: [`Your ${sub.plan.name} subscription is scheduled for renewal on ${sub.nextBillingAt.toLocaleDateString("en-IN")}.`, "Review your billing details in the Gym Owner Portal."],
    });
  }
  const failedRows = await prisma.saasSubscription.findMany({
    where: { status: "past_due", lastPaymentFailureAt: { not: null, gte: new Date(now.getTime() - 30 * 86400000) } },
    select: { id: true, gymId: true, lastPaymentFailureAt: true }, take: 300,
  });
  for (const sub of failedRows) await notifySubscriptionOwners(sub, {
    category: "billing", title: "SaaS payment needs attention", preview: "The Fitness Sphere subscription payment needs attention.",
    dedupeKey: `saas-payment-failed:${sub.id}:${dayKey(sub.lastPaymentFailureAt)}`,
    subject: "Fitness Sphere subscription payment failed", heading: "Payment needs attention",
    paragraphs: ["We could not confirm your latest Fitness Sphere subscription payment.", "Open the Gym Owner Portal subscriptions page or contact support."],
  });
  return { trials: trialRows.length, renewals: renewalRows.length, failures: failedRows.length };
};

const runPendingInvitationReminders = async () => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - 24 * 3600000);
  const rows = await prisma.ownerInvitation.findMany({
    where: { status: { in: ["pending", "sent"] }, createdAt: { lte: cutoff }, expiresAt: { gt: now }, user: { is: { status: "inactive", role: "GYM_OWNER" } } },
    select: { id: true, gymId: true, email: true, gym: { select: { gymName: true } }, user: { select: { name: true } } }, take: 200,
  });
  for (const invitation of rows) {
    await enqueueEmail({
      gymId: invitation.gymId, templateKey: "owner.invitation.reminder",
      idempotencyKey: `owner-invitation-reminder:${invitation.id}:${dayKey(now)}`,
      message: { to: invitation.email, subject: `Reminder: set up your ${invitation.gym.gymName} owner account`, heading: "Your owner invitation is waiting", paragraphs: [`Hello ${invitation.user.name}, your Fitness Sphere invitation for ${invitation.gym.gymName} is still pending.`, "Use the original invitation email to set your password. If it expired, contact the platform administrator to request a new invitation."], portal: "GYM OWNER INVITATION" },
    });
  }
  return rows.length;
};

const runReminderJobs = async () => {
  const results = {};
  for (const [name, task] of Object.entries({ membership: runMembershipExpiryReminders, memberPayments: runPendingPaymentReminders, saas: runSaasReminders, invitations: runPendingInvitationReminders })) {
    try { results[name] = await task(); }
    catch (error) { console.error(`[JOBS] ${name} reminder sweep failed (${error.code || "JOB_FAILED"}).`); results[name] = { failed: true }; }
  }
  return results;
};

let scheduledTasks = [];
const startBatch6Jobs = () => {
  if (scheduledTasks.length) return () => {};
  const emailSchedule = process.env.EMAIL_QUEUE_CRON || "* * * * *";
  const reminderSchedule = process.env.REMINDER_CRON || "15 * * * *";
  if (!cron.validate(emailSchedule) || !cron.validate(reminderSchedule)) throw new Error("Batch 6 job schedule is invalid.");
  scheduledTasks = [
    cron.schedule(emailSchedule, () => drainEmailQueue().catch((error) => console.error(`[JOBS] Email queue drain failed (${error.code || "JOB_FAILED"}).`))),
    cron.schedule(reminderSchedule, () => runReminderJobs().catch((error) => console.error(`[JOBS] Reminder sweep failed (${error.code || "JOB_FAILED"}).`))),
  ];
  return stopBatch6Jobs;
};

const stopBatch6Jobs = () => { for (const task of scheduledTasks) task.stop(); scheduledTasks = []; };

module.exports = { runPendingPaymentReminders, runSaasReminders, runPendingInvitationReminders, runReminderJobs, startBatch6Jobs, stopBatch6Jobs };
