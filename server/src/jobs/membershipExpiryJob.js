const { prisma } = require("../config/prisma");
const { notifyMember } = require("../services/communicationService");

const parseReminderDays = () => {
  const parsed = String(process.env.MEMBERSHIP_EXPIRY_REMINDER_DAYS || "7,1")
    .split(",").map((value) => Number(value.trim())).filter((value) => Number.isInteger(value) && value > 0 && value <= 60);
  return [...new Set(parsed)].sort((a, b) => b - a);
};

const runMembershipExpiryReminders = async () => {
  const days = parseReminderDays();
  if (!days.length) return { examined: 0, created: 0 };
  const now = new Date();
  const memberships = await prisma.membership.findMany({
    where: { status: "active", endDate: { gt: now, lte: new Date(now.getTime() + days[0] * 86400000) }, gym: { is: { status: "active" } }, member: { is: { status: "active", user: { is: { status: "active", role: "GYM_MEMBER" } } } } },
    select: { id: true, gymId: true, endDate: true, memberId: true, plan: { select: { name: true } } },
    orderBy: { endDate: "asc" }, take: 500,
  });
  let created = 0;
  for (const membership of memberships) {
    for (const day of days) {
      if (membership.endDate.getTime() > now.getTime() + day * 86400000) continue;
      const result = await notifyMember({
        gymId: membership.gymId, memberId: membership.memberId, category: "membership",
        title: "Membership ending soon", preview: "Your membership is approaching its end date.", href: "/member/membership",
        dedupeKey: `membership-expiry:${membership.id}:${day}d`, templateKey: "membership.expiry",
        subject: "Your gym membership is ending soon", heading: "Membership expiry reminder",
        paragraphs: [`Your ${membership.plan.name} membership is scheduled to end on ${membership.endDate.toLocaleDateString("en-IN")}.`, "Contact your gym to renew and avoid an interruption."],
      });
      if (result.notification) created += 1;
    }
  }
  return { examined: memberships.length, created };
};

module.exports = { runMembershipExpiryReminders, parseReminderDays };
