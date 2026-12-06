const { prisma } = require("../config/prisma");
const { invalidateTenantCache } = require("../middleware/tenantMiddleware");
const generateObjectId = require("../utils/generateObjectId");
const {
  auditQuery, domainQuery, gymListQuery, gymStatusBody, planBody, planParams,
  planUpdateBody, subscriptionChange, subscriptionParams, subscriptionQuery,
} = require("../validators/platformControlValidator");

const invalid = (res, parsed, message) => res.status(400).json({ success: false, message, errors: parsed.error.flatten().fieldErrors });
const paging = ({ page, limit }) => ({ skip: (page - 1) * limit, take: limit });
const writeAudit = (db, { adminId, action, entityType, entityId, metadata }) => db.platformAuditLog.create({
  data: { id: generateObjectId(), platformAdminId: adminId, action, entityType, entityId, metadata: metadata || undefined },
});
const safePlan = (plan) => ({ ...plan, monthlyPrice: Number(plan.monthlyPrice), yearlyPrice: Number(plan.yearlyPrice) });
const gymSummarySelect = {
  id: true, gymName: true, slug: true, email: true, phone: true, status: true, address: true, createdAt: true,
  users: { where: { role: "GYM_OWNER" }, select: { id: true, name: true, email: true, phone: true, status: true }, take: 1 },
  domains: { where: { isPrimary: true }, select: { id: true, hostname: true, status: true, verifiedAt: true, activatedAt: true }, take: 1 },
  saasSubscription: { select: { id: true, status: true, billingCycle: true, trialStartAt: true, trialEndAt: true, currentPeriodEnd: true, gracePeriodEndAt: true, plan: { select: { id: true, code: true, name: true, monthlyPrice: true, yearlyPrice: true } } } },
};

const getControlOverview = async (req, res, next) => {
  try {
    const now = new Date();
    const inThirtyDays = new Date(now.getTime() + 30 * 86400000);
    const [summaryRows, upcomingTrials, recentGyms, recentActivities] = await Promise.all([
      prisma.$queryRaw`WITH gym_counts AS (
        SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'active')::int AS active,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS inactive,
          COUNT(*) FILTER (WHERE status = 'suspended')::int AS suspended FROM "Gym"
      ), application_counts AS (
        SELECT COUNT(*) FILTER (WHERE status IN ('submitted', 'changes_requested'))::int AS pending,
          COUNT(*) FILTER (WHERE status = 'under_review')::int AS under_review FROM "GymApplication"
      ), subscription_counts AS (
        SELECT COUNT(*) FILTER (WHERE status = 'trialing' AND "trialEndAt" > ${now})::int AS trials,
          COUNT(*) FILTER (WHERE status = 'active')::int AS paid_subscriptions,
          COUNT(*) FILTER (WHERE status = 'past_due')::int AS past_due,
          COUNT(*) FILTER (WHERE status = 'suspended' OR (status = 'past_due' AND "gracePeriodEndAt" <= ${now})
            OR (status = 'cancelled' AND "currentPeriodEnd" <= ${now}))::int AS expired
        FROM "SaasSubscription"
      ), revenue_summary AS (
        SELECT COALESCE(SUM(latest_invoice.amount / CASE WHEN latest_invoice."billingCycle" = 'yearly' THEN 12 ELSE 1 END), 0)::numeric AS revenue,
          COUNT(latest_invoice.amount)::int AS supported
        FROM "SaasSubscription" subscription
        LEFT JOIN LATERAL (
          SELECT invoice.amount, invoice."billingCycle" FROM "PlatformInvoice" invoice
          WHERE invoice."gymId" = subscription."gymId" AND invoice."subscriptionId" = subscription.id
            AND invoice.status = 'paid'
            AND EXISTS (SELECT 1 FROM "PlatformPayment" payment WHERE payment."gymId" = invoice."gymId"
              AND payment."invoiceId" = invoice.id AND payment.status = 'captured')
          ORDER BY invoice."paidAt" DESC LIMIT 1
        ) latest_invoice ON true
        WHERE subscription.status = 'active'
      )
      SELECT * FROM gym_counts CROSS JOIN application_counts CROSS JOIN subscription_counts CROSS JOIN revenue_summary`,
      prisma.saasSubscription.findMany({ where: { status: "trialing", trialEndAt: { gte: now, lte: inThirtyDays } }, orderBy: { trialEndAt: "asc" }, take: 10, select: { id: true, trialEndAt: true, gym: { select: { id: true, gymName: true, slug: true } }, plan: { select: { name: true } } } }),
      prisma.gym.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: gymSummarySelect }),
      prisma.platformAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 10, include: { platformAdmin: { select: { id: true, name: true, email: true } } } }),
    ]);
    const counts = summaryRows[0];
    return res.json({ success: true, overview: {
      totalGyms: counts.total, activeGyms: counts.active, inactiveGyms: counts.inactive, suspendedGyms: counts.suspended,
      pendingApplications: counts.pending, underReviewApplications: counts.under_review,
      trialingSubscriptions: counts.trials, activePaidSubscriptions: counts.paid_subscriptions, pastDueSubscriptions: counts.past_due, expiredSubscriptions: counts.expired,
      monthlyRecurringRevenue: Number(counts.supported) ? Number(Number(counts.revenue).toFixed(2)) : null,
      upcomingTrials: upcomingTrials.map((item) => ({ id: item.id, gym: item.gym, plan: item.plan.name, trialEndAt: item.trialEndAt })),
      recentGyms, recentActivities,
    } });
  } catch (error) { return next(error); }
};

const listPlatformGyms = async (req, res, next) => {
  try {
    const parsed = gymListQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed, "Invalid gym list filters.");
    const { page, limit, search, status, subscription } = parsed.data;
    const where = {};
    if (status === "active") where.status = "active";
    if (status === "suspended") where.status = "suspended";
    if (status === "inactive") where.status = "cancelled";
    const subWhere = subscription === "trial" ? { status: "trialing" }
      : subscription === "paid" ? { status: "active" }
        : subscription === "past_due" ? { status: "past_due" }
          : subscription === "cancelled" ? { status: "cancelled" }
            : subscription === "expired" ? { OR: [{ status: "suspended" }, { status: "past_due", gracePeriodEndAt: { lte: new Date() } }] } : null;
    if (subWhere) where.saasSubscription = { is: subWhere };
    if (search) where.OR = [
      { gymName: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } },
      { users: { some: { role: "GYM_OWNER", email: { contains: search, mode: "insensitive" } } } },
    ];
    const [gyms, total] = await Promise.all([
      prisma.gym.findMany({ where, ...paging(parsed.data), orderBy: { createdAt: "desc" }, select: gymSummarySelect }),
      prisma.gym.count({ where }),
    ]);
    return res.json({ success: true, gyms, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (error) { return next(error); }
};

const getPlatformGym = async (req, res, next) => {
  try {
    const id = String(req.params.id || "");
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ success: false, message: "Invalid gym ID." });
    const gym = await prisma.gym.findUnique({ where: { id }, select: {
      ...gymSummarySelect, timezone: true, logo: true, websiteSettings: true,
      application: { select: { id: true, gymName: true, email: true, ownerName: true, ownerEmail: true, ownerPhone: true, status: true, createdAt: true, reviewedAt: true, provisionedAt: true } },
      _count: { select: { members: true, users: true } },
      saasSubscription: { select: { id: true, status: true, billingCycle: true, trialStartAt: true, trialEndAt: true, currentPeriodStart: true, currentPeriodEnd: true, gracePeriodEndAt: true, cancelledAt: true, plan: { select: { id: true, code: true, name: true, monthlyPrice: true, yearlyPrice: true } }, invoices: { orderBy: { createdAt: "desc" }, take: 12, select: { id: true, invoiceNumber: true, amount: true, currency: true, status: true, billingCycle: true, dueDate: true, paidAt: true, createdAt: true, payments: { select: { id: true, status: true, provider: true, paidAt: true } } } } } },
    } });
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    return res.json({ success: true, gym });
  } catch (error) { return next(error); }
};

const updatePlatformGymStatus = async (req, res, next) => {
  try {
    const parsed = gymStatusBody.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Choose a valid gym status action.");
    const gymId = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(gymId)) return res.status(400).json({ success: false, message: "Invalid gym ID." });
    const current = await prisma.gym.findUnique({ where: { id: gymId }, select: { id: true, gymName: true, slug: true, status: true } });
    if (!current) return res.status(404).json({ success: false, message: "Gym not found." });
    const nextStatus = parsed.data.action === "suspend" ? "suspended" : "active";
    if (current.status === nextStatus) return res.json({ success: true, gym: current, unchanged: true });
    const gym = await prisma.$transaction(async (tx) => {
      const updated = await tx.gym.update({ where: { id: gymId }, data: { status: nextStatus }, select: { id: true, gymName: true, slug: true, status: true } });
      await writeAudit(tx, { adminId: req.platformAdmin.id, action: `gym.${parsed.data.action}`, entityType: "gym", entityId: gymId, metadata: { gymName: current.gymName, from: current.status, to: nextStatus } });
      return updated;
    });
    invalidateTenantCache(current.slug);
    return res.json({ success: true, gym });
  } catch (error) { return next(error); }
};

const listSaasPlans = async (req, res, next) => {
  try {
    const plans = await prisma.saasPlan.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { subscriptions: true } } } });
    return res.json({ success: true, plans: plans.map((plan) => ({ ...safePlan(plan), subscriberCount: plan._count.subscriptions })) });
  } catch (error) { return next(error); }
};

const createSaasPlan = async (req, res, next) => {
  try {
    const parsed = planBody.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Invalid SaaS plan details.");
    const plan = await prisma.$transaction(async (tx) => {
      const created = await tx.saasPlan.create({ data: { id: generateObjectId(), ...parsed.data } });
      await writeAudit(tx, { adminId: req.platformAdmin.id, action: "saasPlan.created", entityType: "saasPlan", entityId: created.id, metadata: { code: created.code, name: created.name } });
      return created;
    });
    return res.status(201).json({ success: true, plan: safePlan(plan) });
  } catch (error) { return next(error); }
};

const updateSaasPlan = async (req, res, next) => {
  try {
    const params = planParams.safeParse(req.params);
    const parsed = planUpdateBody.safeParse(req.body);
    if (!params.success) return invalid(res, params, "Invalid plan ID.");
    if (!parsed.success) return invalid(res, parsed, "Invalid SaaS plan update.");
    const before = await prisma.saasPlan.findUnique({ where: { id: params.data.id } });
    if (!before) return res.status(404).json({ success: false, message: "SaaS plan not found." });
    const plan = await prisma.$transaction(async (tx) => {
      const updated = await tx.saasPlan.update({ where: { id: before.id }, data: parsed.data });
      await writeAudit(tx, { adminId: req.platformAdmin.id, action: "saasPlan.updated", entityType: "saasPlan", entityId: before.id, metadata: { changes: Object.keys(parsed.data), fromActive: before.isActive, toActive: updated.isActive } });
      return updated;
    });
    return res.json({ success: true, plan: safePlan(plan) });
  } catch (error) { return next(error); }
};

const listPlatformSubscriptions = async (req, res, next) => {
  try {
    const parsed = subscriptionQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed, "Invalid subscription filters.");
    const { page, limit, search, status } = parsed.data;
    const where = {
      ...(status !== "all" ? { status } : {}),
      ...(search ? {
        gym: { is: { OR: [
          { gymName: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
          { users: { some: { role: "GYM_OWNER", email: { contains: search, mode: "insensitive" } } } },
        ] } },
      } : {}),
    };
    const [subscriptions, total] = await Promise.all([
      prisma.saasSubscription.findMany({ where, ...paging(parsed.data), orderBy: [{ trialEndAt: "asc" }, { updatedAt: "desc" }], select: {
        id: true, gymId: true, planId: true, billingCycle: true, status: true, trialStartAt: true, trialEndAt: true, currentPeriodStart: true, currentPeriodEnd: true, nextBillingAt: true, gracePeriodEndAt: true, cancelledAt: true, createdAt: true, updatedAt: true,
        gym: { select: { id: true, gymName: true, slug: true, status: true, users: { where: { role: "GYM_OWNER" }, select: { name: true, email: true }, take: 1 } } },
        plan: { select: { id: true, code: true, name: true, monthlyPrice: true, yearlyPrice: true, currency: true } },
        invoices: { orderBy: { createdAt: "desc" }, take: 8, select: { id: true, invoiceNumber: true, amount: true, currency: true, status: true, billingCycle: true, dueDate: true, paidAt: true, createdAt: true, payments: { select: { id: true, status: true, provider: true, paidAt: true } } } },
      } }),
      prisma.saasSubscription.count({ where }),
    ]);
    return res.json({ success: true, subscriptions, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (error) { return next(error); }
};

const updatePlatformSubscription = async (req, res, next) => {
  try {
    const params = subscriptionParams.safeParse(req.params);
    const parsed = subscriptionChange.safeParse(req.body);
    if (!params.success) return invalid(res, params, "Invalid subscription ID.");
    if (!parsed.success) return invalid(res, parsed, "Invalid subscription adjustment.");
    const current = await prisma.saasSubscription.findUnique({ where: { id: params.data.id }, include: { plan: { select: { id: true, code: true, name: true } }, gym: { select: { id: true, gymName: true } } } });
    if (!current) return res.status(404).json({ success: false, message: "SaaS subscription not found." });
    let data;
    let metadata;
    if (parsed.data.action === "change_plan") {
      const plan = await prisma.saasPlan.findFirst({ where: { id: parsed.data.planId, isActive: true }, select: { id: true, code: true, name: true } });
      if (!plan) return res.status(400).json({ success: false, message: "Choose an active SaaS plan." });
      data = { planId: plan.id };
      metadata = { gymName: current.gym.gymName, fromPlan: current.plan.code, toPlan: plan.code, chargeCreated: false };
    } else {
      if (current.status !== "trialing" || !current.trialEndAt) return res.status(409).json({ success: false, message: "Only an active trial can be extended." });
      const trialEndAt = new Date(current.trialEndAt.getTime() + parsed.data.days * 86400000);
      const gracePeriodEndAt = new Date(trialEndAt.getTime() + 7 * 86400000);
      data = { trialEndAt, currentPeriodEnd: trialEndAt, nextBillingAt: trialEndAt, gracePeriodEndAt };
      metadata = { gymName: current.gym.gymName, days: parsed.data.days, from: current.trialEndAt, to: trialEndAt };
    }
    const subscription = await prisma.$transaction(async (tx) => {
      const updated = await tx.saasSubscription.update({ where: { id: current.id }, data, select: { id: true, gymId: true, planId: true, status: true, billingCycle: true, trialStartAt: true, trialEndAt: true, currentPeriodEnd: true, gracePeriodEndAt: true, plan: { select: { code: true, name: true } } } });
      await writeAudit(tx, { adminId: req.platformAdmin.id, action: `subscription.${parsed.data.action}`, entityType: "saasSubscription", entityId: current.id, metadata });
      return updated;
    });
    return res.json({ success: true, subscription, billingAction: "none" });
  } catch (error) { return next(error); }
};

const listPlatformDomains = async (req, res, next) => {
  try {
    const parsed = domainQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed, "Invalid domain filters.");
    const { page, limit, status, search } = parsed.data;
    const where = { ...(status !== "all" ? { status } : {}), ...(search ? { OR: [{ hostname: { contains: search, mode: "insensitive" } }, { gym: { is: { gymName: { contains: search, mode: "insensitive" } } } }] } : {}) };
    const [domains, total] = await Promise.all([
      prisma.gymDomain.findMany({ where, ...paging(parsed.data), orderBy: { createdAt: "desc" }, select: { id: true, gymId: true, hostname: true, isPrimary: true, status: true, dnsVerifiedAt: true, httpsVerifiedAt: true, verifiedAt: true, activatedAt: true, verificationError: true, createdAt: true, gym: { select: { gymName: true, slug: true, status: true } } } }),
      prisma.gymDomain.count({ where }),
    ]);
    return res.json({ success: true, domains, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (error) { return next(error); }
};

const listPlatformAuditLogs = async (req, res, next) => {
  try {
    const parsed = auditQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res, parsed, "Invalid audit log filters.");
    const { page, limit, action, entityType } = parsed.data;
    const where = { ...(action ? { action: { contains: action, mode: "insensitive" } } : {}), ...(entityType ? { entityType } : {}) };
    const [logs, total] = await Promise.all([
      prisma.platformAuditLog.findMany({ where, ...paging(parsed.data), orderBy: { createdAt: "desc" }, include: { platformAdmin: { select: { id: true, name: true, email: true } } } }),
      prisma.platformAuditLog.count({ where }),
    ]);
    return res.json({ success: true, logs, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (error) { return next(error); }
};

module.exports = { createSaasPlan, getControlOverview, getPlatformGym, listPlatformAuditLogs, listPlatformDomains, listPlatformGyms, listPlatformSubscriptions, listSaasPlans, updatePlatformGymStatus, updatePlatformSubscription, updateSaasPlan };
