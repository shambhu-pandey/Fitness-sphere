const PDFDocument = require("pdfkit");
const { Prisma } = require("../../generated/prisma");
const { prisma } = require("../config/prisma");
const { addCalendarDays, countCalendarDays, getLocalDate } = require("../utils/gymDate");
const { analyticsQuerySchema, resolveAnalyticsRange } = require("../utils/analyticsFilters");

const asNumber = (value) => Number(value || 0);
const countRows = (rows, key) => Object.fromEntries(rows.map((row) => [row[key], row._count._all]));
const moneyRows = (rows, key) => Object.fromEntries(rows.map((row) => [row[key], asNumber(row._sum.amount)]));
const percentage = (part, total) => total ? Math.round((part / total) * 10000) / 100 : null;
const completeSeries = (range, rows, keys) => {
  if (!rows.length) return [];
  const values = new Map(rows.map((row) => [row.date, row]));
  const result = [];
  if (range.bucket === "month") {
    let cursor = `${range.fromDate.slice(0, 7)}-01`;
    const lastMonth = `${range.toDate.slice(0, 7)}-01`;
    while (cursor <= lastMonth) {
      const row = values.get(cursor) || {};
      result.push({ date: cursor, ...Object.fromEntries(keys.map((key) => [key, row[key] || 0])) });
      const next = new Date(`${cursor}T00:00:00.000Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      cursor = next.toISOString().slice(0, 10);
    }
    return result;
  }
  for (let date = range.fromDate; date <= range.toDate; date = addCalendarDays(date, 1)) {
    const row = values.get(date) || {};
    result.push({ date, ...Object.fromEntries(keys.map((key) => [key, row[key] || 0])) });
  }
  return result;
};
const invalidQuery = (res, parsed) => res.status(400).json({ success: false, message: "Invalid analytics filters.", errors: parsed.error.flatten().fieldErrors });

const parseQuery = (req, res, timeZone, mode) => {
  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) return { response: invalidQuery(res, parsed) };
  const gymOnlyFilters = ["method", "paymentStatus", "membershipStatus"];
  const platformOnlyFilters = ["gymId", "status", "billingCycle"];
  const invalidModeFilter = mode === "gym"
    ? platformOnlyFilters.some((key) => parsed.data[key] !== undefined)
    : gymOnlyFilters.some((key) => parsed.data[key] !== undefined);
  if (invalidModeFilter) return { response: res.status(400).json({ success: false, message: "One or more filters are not supported for this analytics endpoint." }) };
  const range = resolveAnalyticsRange(parsed.data, timeZone);
  if (range.error) return { response: res.status(400).json({ success: false, message: range.error }) };
  return { filters: parsed.data, range };
};

const addIf = (target, key, value) => {
  if (value !== undefined) target[key] = value;
};

const platformGymWhere = (filters) => {
  const where = {};
  addIf(where, "id", filters.gymId);
  if (filters.planId || filters.billingCycle || ["trialing", "active", "past_due", "suspended", "cancelled"].includes(filters.status)) {
    const subscription = {};
    addIf(subscription, "planId", filters.planId);
    addIf(subscription, "billingCycle", filters.billingCycle);
    if (["trialing", "active", "past_due", "suspended", "cancelled"].includes(filters.status)) subscription.status = filters.status;
    where.saasSubscription = { is: subscription };
  }
  return where;
};

const platformSubscriptionWhere = (filters) => {
  const where = {};
  addIf(where, "gymId", filters.gymId);
  addIf(where, "planId", filters.planId);
  addIf(where, "billingCycle", filters.billingCycle);
  if (["trialing", "active", "past_due", "suspended", "cancelled"].includes(filters.status)) where.status = filters.status;
  return where;
};

const platformPaymentConditions = (range, filters, start = range.startAt, end = range.endAt, refund = false) => {
  const dateField = refund ? Prisma.raw('COALESCE(payment."refundedAt", payment."paidAt")') : Prisma.raw('payment."paidAt"');
  const states = refund ? Prisma.sql`payment.status = 'refunded'` : Prisma.sql`payment.status IN ('captured', 'refunded')`;
  const conditions = [Prisma.sql`${dateField} >= ${start}`, Prisma.sql`${dateField} < ${end}`, states];
  if (filters.gymId) conditions.push(Prisma.sql`payment."gymId" = ${filters.gymId}`);
  if (filters.planId) conditions.push(Prisma.sql`payment."invoiceId" IN (SELECT invoice.id FROM "PlatformInvoice" invoice WHERE invoice."planId" = ${filters.planId})`);
  if (filters.billingCycle) conditions.push(Prisma.sql`payment."invoiceId" IN (SELECT invoice.id FROM "PlatformInvoice" invoice WHERE invoice."billingCycle" = ${filters.billingCycle}::"SaasBillingCycle")`);
  if (filters.status) conditions.push(Prisma.sql`payment."invoiceId" IN (SELECT invoice.id FROM "PlatformInvoice" invoice WHERE invoice."subscriptionId" IN (SELECT subscription.id FROM "SaasSubscription" subscription WHERE subscription."status" = ${filters.status}::"SaasSubscriptionStatus"))`);
  return Prisma.join(conditions, " AND ");
};

const platformRevenueTotal = async (range, filters, start = range.startAt, end = range.endAt) => {
  const paidWhere = platformPaymentConditions(range, filters, start, end);
  const refundWhere = platformPaymentConditions(range, filters, start, end, true);
  const [row] = await prisma.$queryRaw(Prisma.sql`
    SELECT
      (SELECT COALESCE(SUM(payment.amount), 0) FROM "PlatformPayment" payment WHERE ${paidWhere}) AS gross,
      (SELECT COALESCE(SUM(COALESCE(payment."refundAmount", payment.amount)), 0) FROM "PlatformPayment" payment WHERE ${refundWhere}) AS refunds,
      (SELECT COUNT(*)::int FROM "PlatformPayment" payment WHERE ${paidWhere}) AS count
  `);
  const gross = asNumber(row.gross);
  const refunds = asNumber(row.refunds);
  return { net: gross - refunds, gross, refunds, count: row.count };
};

const platformRevenueTrend = async (range, filters) => {
  const paidWhere = platformPaymentConditions(range, filters);
  const refundWhere = platformPaymentConditions(range, filters, range.startAt, range.endAt, true);
  return prisma.$queryRaw(Prisma.sql`
    WITH revenue_rows AS (
      SELECT date_trunc(${range.bucket}, payment."paidAt")::date AS date, SUM(payment.amount) AS gross, 0::numeric AS refunds
      FROM "PlatformPayment" payment WHERE ${paidWhere} GROUP BY 1
      UNION ALL
      SELECT date_trunc(${range.bucket}, COALESCE(payment."refundedAt", payment."paidAt"))::date AS date, 0::numeric AS gross, SUM(COALESCE(payment."refundAmount", payment.amount)) AS refunds
      FROM "PlatformPayment" payment WHERE ${refundWhere} GROUP BY 1
    )
    SELECT date::text AS date, SUM(gross) AS gross, SUM(refunds) AS refunds, SUM(gross - refunds) AS amount
    FROM revenue_rows GROUP BY date ORDER BY date
  `).then((rows) => rows.map((row) => ({ date: row.date, gross: asNumber(row.gross), refunds: asNumber(row.refunds), amount: asNumber(row.amount) })));
};

const platformRevenueBreakdown = async (range, filters) => {
  const collected = [Prisma.sql`payment."paidAt" >= ${range.startAt}`, Prisma.sql`payment."paidAt" < ${range.endAt}`, Prisma.sql`payment.status IN ('captured', 'refunded')`];
  const refunded = [Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") >= ${range.startAt}`, Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") < ${range.endAt}`, Prisma.sql`payment.status = 'refunded'`];
  if (filters.gymId) {
    collected.push(Prisma.sql`payment."gymId" = ${filters.gymId}`);
    refunded.push(Prisma.sql`payment."gymId" = ${filters.gymId}`);
  }
  if (filters.planId) {
    collected.push(Prisma.sql`invoice."planId" = ${filters.planId}`);
    refunded.push(Prisma.sql`invoice."planId" = ${filters.planId}`);
  }
  if (filters.billingCycle) {
    collected.push(Prisma.sql`invoice."billingCycle" = ${filters.billingCycle}::"SaasBillingCycle"`);
    refunded.push(Prisma.sql`invoice."billingCycle" = ${filters.billingCycle}::"SaasBillingCycle"`);
  }
  if (filters.status) {
    collected.push(Prisma.sql`subscription."status" = ${filters.status}::"SaasSubscriptionStatus"`);
    refunded.push(Prisma.sql`subscription."status" = ${filters.status}::"SaasSubscriptionStatus"`);
  }
  const collectedWhere = Prisma.join(collected, " AND ");
  const refundedWhere = Prisma.join(refunded, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    SELECT invoice."planId", plan.name, invoice."billingCycle",
      SUM(CASE WHEN ${collectedWhere} THEN payment.amount ELSE 0 END) AS gross,
      SUM(CASE WHEN ${refundedWhere} THEN COALESCE(payment."refundAmount", payment.amount) ELSE 0 END) AS refunds
    FROM "PlatformPayment" payment
    JOIN "PlatformInvoice" invoice ON invoice."gymId" = payment."gymId" AND invoice.id = payment."invoiceId"
    JOIN "SaasPlan" plan ON plan.id = invoice."planId"
    JOIN "SaasSubscription" subscription ON subscription."gymId" = invoice."gymId" AND subscription.id = invoice."subscriptionId"
    WHERE (${collectedWhere}) OR (${refundedWhere})
    GROUP BY invoice."planId", plan.name, invoice."billingCycle"
    ORDER BY plan.name, invoice."billingCycle"
  `).then((rows) => rows.map((row) => ({ planId: row.planId, plan: row.name, billingCycle: row.billingCycle, gross: asNumber(row.gross), refunds: asNumber(row.refunds), net: asNumber(row.gross) - asNumber(row.refunds) })));
};

const platformRegistrationTrend = (table, range, filters) => {
  const userTable = table !== "Gym";
  const tableName = userTable ? Prisma.raw('"User"') : Prisma.raw('"Gym"');
  const dateField = Prisma.raw('"createdAt"');
  const conditions = [Prisma.sql`${dateField} >= ${range.startAt}`, Prisma.sql`${dateField} < ${range.endAt}`];
  if (filters.gymId && !userTable) conditions.push(Prisma.sql`"id" = ${filters.gymId}`);
  if (filters.gymId && userTable) conditions.push(Prisma.sql`"gymId" = ${filters.gymId}`);
  if (filters.planId && userTable) conditions.push(Prisma.sql`"gymId" IN (SELECT "gymId" FROM "SaasSubscription" WHERE "planId" = ${filters.planId})`);
  if (filters.billingCycle && userTable) conditions.push(Prisma.sql`"gymId" IN (SELECT "gymId" FROM "SaasSubscription" WHERE "billingCycle" = ${filters.billingCycle}::"SaasBillingCycle")`);
  if (["trialing", "active", "past_due", "suspended", "cancelled"].includes(filters.status) && userTable) conditions.push(Prisma.sql`"gymId" IN (SELECT "gymId" FROM "SaasSubscription" WHERE "status" = ${filters.status}::"SaasSubscriptionStatus")`);
  if (table === "Member") conditions.push(Prisma.sql`role = 'GYM_MEMBER'::"UserRole"`);
  if ((filters.planId || filters.billingCycle || filters.status) && !userTable) {
    const subscriptionFilters = [];
    if (filters.planId) subscriptionFilters.push(Prisma.sql`"planId" = ${filters.planId}`);
    if (filters.billingCycle) subscriptionFilters.push(Prisma.sql`"billingCycle" = ${filters.billingCycle}::"SaasBillingCycle"`);
    if (["trialing", "active", "past_due", "suspended", "cancelled"].includes(filters.status)) subscriptionFilters.push(Prisma.sql`"status" = ${filters.status}::"SaasSubscriptionStatus"`);
    conditions.push(Prisma.sql`"id" IN (SELECT "gymId" FROM "SaasSubscription" WHERE ${Prisma.join(subscriptionFilters, " AND ")})`);
  }
  if (table === "User") conditions.push(Prisma.sql`role = 'GYM_MEMBER'::"UserRole"`);
  const where = Prisma.join(conditions, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    SELECT date_trunc(${range.bucket}, ${dateField})::date::text AS date, COUNT(*)::int AS count
    FROM ${tableName} WHERE ${where} GROUP BY 1 ORDER BY 1
  `).then((rows) => rows.map((row) => ({ date: row.date, count: row.count })));
};

const platformTrialConversions = (range, filters) => {
  const conditions = [Prisma.sql`subscription."trialEndAt" >= ${range.startAt}`, Prisma.sql`subscription."trialEndAt" < ${range.endAt}`];
  if (filters.gymId) conditions.push(Prisma.sql`subscription."gymId" = ${filters.gymId}`);
  if (filters.planId) conditions.push(Prisma.sql`subscription."planId" = ${filters.planId}`);
  if (filters.billingCycle) conditions.push(Prisma.sql`subscription."billingCycle" = ${filters.billingCycle}::"SaasBillingCycle"`);
  if (filters.status) conditions.push(Prisma.sql`subscription."status" = ${filters.status}::"SaasSubscriptionStatus"`);
  const where = Prisma.join(conditions, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    SELECT COUNT(*)::int AS count FROM "SaasSubscription" subscription
    WHERE ${where} AND EXISTS (
      SELECT 1 FROM "PlatformInvoice" invoice
      JOIN "PlatformPayment" payment ON payment."gymId" = invoice."gymId" AND payment."invoiceId" = invoice.id
      WHERE invoice."gymId" = subscription."gymId" AND invoice."subscriptionId" = subscription.id
        AND payment.status IN ('captured', 'refunded') AND payment."paidAt" >= subscription."trialEndAt"
    )
  `).then(([row]) => row.count);
};

const getPlatformAnalytics = async (req, res, next) => {
  try {
    const parsed = parseQuery(req, res, "Asia/Kolkata", "platform");
    if (parsed.response) return parsed.response;
    const { filters, range } = parsed;
    const gymWhere = platformGymWhere(filters);
    const subscriptionWhere = platformSubscriptionWhere(filters);
    const subscriptionCohortWhere = subscriptionWhere;
    const userCurrentWhere = {};
    if (filters.gymId) userCurrentWhere.gymId = filters.gymId;
    if (filters.planId || filters.billingCycle || filters.status) userCurrentWhere.gym = { saasSubscription: { is: { ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}), ...(filters.status ? { status: filters.status } : {}) } } };
    const platformMemberWhere = {};
    if (filters.gymId) platformMemberWhere.gymId = filters.gymId;
    if (filters.planId || filters.billingCycle || filters.status) platformMemberWhere.gym = { saasSubscription: { is: { ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}), ...(filters.status ? { status: filters.status } : {}) } } };
    const userWhere = { createdAt: { gte: range.startAt, lt: range.endAt } };
    Object.assign(userWhere, userCurrentWhere);
    const invoiceScope = {
      ...(filters.gymId ? { gymId: filters.gymId } : {}),
      ...(filters.planId ? { planId: filters.planId } : {}),
      ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}),
      ...(filters.status ? { subscription: { is: { status: filters.status } } } : {}),
    };
    const applicationWhere = { createdAt: { gte: range.startAt, lt: range.endAt } };
    if (filters.gymId) applicationWhere.gym = { is: { id: filters.gymId } };
    if (filters.planId || filters.billingCycle || filters.status) applicationWhere.gym = { is: { ...(filters.gymId ? { id: filters.gymId } : {}), saasSubscription: { is: { ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}), ...(filters.status ? { status: filters.status } : {}) } } } };
    const invoicePaymentFilter = { is: {
      ...(filters.planId ? { planId: filters.planId } : {}),
      ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}),
      ...(filters.status ? { subscription: { is: { status: filters.status } } } : {}),
    } };
    const paidSubscriptionsQuery = filters.status && filters.status !== "active" ? Promise.resolve([]) : prisma.saasSubscription.findMany({
      where: { ...subscriptionWhere, status: "active" },
      select: { id: true, invoices: { where: { status: "paid", payments: { some: { status: "captured" } } }, orderBy: { paidAt: "desc" }, take: 1, select: { billingCycle: true, payments: { where: { status: "captured" }, orderBy: { paidAt: "desc" }, take: 1, select: { amount: true, refundAmount: true, status: true } } } } },
    });
    const upcomingRenewalsQuery = filters.status && filters.status !== "active" ? Promise.resolve(0) : prisma.saasSubscription.count({ where: { ...subscriptionWhere, status: "active", nextBillingAt: { gte: new Date(), lte: new Date(Date.now() + 30 * 86400000) } } });

    const [totalGyms, activeGyms, suspendedGyms, cancelledGyms, totalGymOwners, newUserRegistrations, totalMembers, newGyms, previousNewGyms,
      subscriptionCounts, expiredSubscriptionCount, paidSubscriptions, trialExpiries, trialConversions, upcomingRenewals, dueInvoices, paidDueInvoices, paymentStatuses, pendingPayments, failedPayments,
      revenue, previousRevenue, revenueTrend, revenueBreakdown, registrationTrend, memberTrend, planGroups, cycleGroups,
      applications, approvedApplications, provisionedApplications, notificationCount, emailStatuses, recentActivity, gyms, plans, userTrend] = await Promise.all([
      prisma.gym.count({ where: gymWhere }),
      prisma.gym.count({ where: { ...gymWhere, status: "active" } }),
      prisma.gym.count({ where: { ...gymWhere, status: "suspended" } }),
      prisma.gym.count({ where: { ...gymWhere, status: "cancelled" } }),
      prisma.user.count({ where: { ...userCurrentWhere, role: "GYM_OWNER" } }),
      prisma.user.count({ where: userWhere }),
      prisma.member.count({ where: platformMemberWhere }),
      prisma.gym.count({ where: { ...gymWhere, createdAt: { gte: range.startAt, lt: range.endAt } } }),
      prisma.gym.count({ where: { ...gymWhere, createdAt: { gte: range.previousStartAt, lt: range.previousEndAt } } }),
      prisma.saasSubscription.groupBy({ by: ["status"], where: subscriptionCohortWhere, _count: { _all: true } }),
      prisma.saasSubscription.count({ where: { ...subscriptionWhere, OR: [
        { status: "suspended" },
        { status: "past_due", gracePeriodEndAt: { lte: new Date() } },
        { status: "cancelled", currentPeriodEnd: { lte: new Date() } },
        { status: "trialing", trialEndAt: { lte: new Date() } },
      ] } }),
      paidSubscriptionsQuery,
      prisma.saasSubscription.count({ where: { ...subscriptionWhere, trialEndAt: { gte: range.startAt, lt: range.endAt } } }),
      platformTrialConversions(range, filters),
      upcomingRenewalsQuery,
      prisma.platformInvoice.count({ where: { ...invoiceScope, dueDate: { gte: range.startAt, lt: range.endAt } } }),
      prisma.platformInvoice.count({ where: { ...invoiceScope, dueDate: { gte: range.startAt, lt: range.endAt }, status: "paid", payments: { some: { status: { in: ["captured", "refunded"] } } } } }),
      prisma.platformPayment.groupBy({ by: ["status"], where: { createdAt: { gte: range.startAt, lt: range.endAt }, ...(filters.gymId ? { gymId: filters.gymId } : {}), invoice: invoicePaymentFilter }, _count: { _all: true }, _sum: { amount: true } }),
      prisma.platformPayment.count({ where: { status: "created", createdAt: { gte: range.startAt, lt: range.endAt }, ...(filters.gymId ? { gymId: filters.gymId } : {}), invoice: invoicePaymentFilter } }),
      prisma.platformPayment.count({ where: { status: "failed", createdAt: { gte: range.startAt, lt: range.endAt }, ...(filters.gymId ? { gymId: filters.gymId } : {}), invoice: invoicePaymentFilter } }),
      platformRevenueTotal(range, filters),
      platformRevenueTotal(range, filters, range.previousStartAt, range.previousEndAt),
      platformRevenueTrend(range, filters),
      platformRevenueBreakdown(range, filters),
      platformRegistrationTrend("Gym", range, filters),
      platformRegistrationTrend("Member", range, filters),
      prisma.saasSubscription.groupBy({ by: ["planId"], where: subscriptionCohortWhere, _count: { _all: true } }),
      prisma.saasSubscription.groupBy({ by: ["billingCycle"], where: subscriptionCohortWhere, _count: { _all: true } }),
      prisma.gymApplication.groupBy({ by: ["status"], where: applicationWhere, _count: { _all: true } }),
      prisma.gymApplication.count({ where: { ...applicationWhere, status: "approved" } }),
      prisma.gymApplication.count({ where: { AND: [applicationWhere, { status: "approved" }, { gym: { isNot: null } }] } }),
      prisma.notification.count({ where: { platformAdminId: { not: null }, createdAt: { gte: range.startAt, lt: range.endAt } } }),
      prisma.emailDeliveryJob.groupBy({ by: ["status"], where: { gymId: null, createdAt: { gte: range.startAt, lt: range.endAt } }, _count: { _all: true } }),
      prisma.platformAuditLog.findMany({ where: { createdAt: { gte: range.startAt, lt: range.endAt } }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, action: true, entityType: true, createdAt: true } }),
      prisma.gym.findMany({ where: gymWhere, select: { id: true, gymName: true }, orderBy: { gymName: "asc" }, take: 250 }),
      prisma.saasPlan.findMany({ where: { isActive: true }, select: { id: true, name: true, code: true }, orderBy: { sortOrder: "asc" } }),
      platformRegistrationTrend("User", range, filters),
    ]);

    const statusCounts = countRows(subscriptionCounts, "status");
    const mrrEntries = paidSubscriptions.map((subscription) => {
      const invoice = subscription.invoices[0];
      const payment = invoice?.payments[0];
      if (!invoice || !payment) return null;
      const refund = payment.status === "refunded" ? (payment.refundAmount == null ? asNumber(payment.amount) : asNumber(payment.refundAmount)) : asNumber(payment.refundAmount);
      const netPaid = Math.max(0, asNumber(payment.amount) - refund);
      return invoice.billingCycle === "yearly" ? netPaid / 12 : netPaid;
    }).filter((value) => value !== null);
    const mrr = mrrEntries.length ? Number(mrrEntries.reduce((sum, value) => sum + value, 0).toFixed(2)) : null;
    const paymentStatusCounts = countRows(paymentStatuses, "status");
    const paymentStatusAmounts = moneyRows(paymentStatuses, "status");
    const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));
    const emailCountMap = countRows(emailStatuses, "status");
    const emailTotal = Object.values(emailCountMap).reduce((sum, value) => sum + value, 0);
    const totalApplications = applications.reduce((sum, row) => sum + row._count._all, 0);
    const growthRate = percentage(newGyms - previousNewGyms, previousNewGyms);
    const revenueGrowthRate = previousRevenue.net ? percentage(revenue.net - previousRevenue.net, previousRevenue.net) : null;
    const allStatuses = ["created", "captured", "failed", "refunded"];
    const trialConversion = trialExpiries ? percentage(trialConversions, trialExpiries) : null;

    return res.json({ success: true, range, filters, metrics: {
      totalGyms, activeGyms, suspendedGyms, inactiveGyms: cancelledGyms,
      trialGyms: statusCounts.trialing || 0,
      expiredSubscriptions: expiredSubscriptionCount,
      totalGymOwners, totalMembers, newGyms, gymGrowthRate: growthRate,
      mrr, arr: mrr === null ? null : Number((mrr * 12).toFixed(2)),
      collectedSaasRevenue: revenue.net, grossSaasCollections: revenue.gross, saasRefunds: revenue.refunds,
      pendingSaasPayments: pendingPayments, failedSaasPayments: failedPayments,
      subscriptionInvoiceCollectionRate: dueInvoices ? percentage(paidDueInvoices, dueInvoices) : null, trialToPaidConversionRate: trialConversion,
      gymChurnRate: null, revenueGrowthRate,
      newApplications: totalApplications, trialExpiries, upcomingRenewals, newUserRegistrations,
      gymOnboardingConversionRate: approvedApplications ? percentage(provisionedApplications, approvedApplications) : null,
    }, series: { revenue: completeSeries(range, revenueTrend, ["amount"]), registrations: completeSeries(range, registrationTrend, ["count"]), memberGrowth: completeSeries(range, memberTrend, ["count"]), userRegistrations: completeSeries(range, userTrend, ["count"]) },
    breakdowns: {
      gymStatuses: [{ name: "Active", count: activeGyms }, { name: "Suspended", count: suspendedGyms }, { name: "Cancelled", count: cancelledGyms }],
      subscriptionStatuses: ["trialing", "active", "past_due", "suspended", "cancelled"].map((status) => ({ status, name: status, count: statusCounts[status] || 0 })),
      plans: planGroups.map((row) => ({ id: row.planId, name: planNames.get(row.planId) || "Unavailable plan", count: row._count._all })),
      billingCycles: cycleGroups.map((row) => ({ name: row.billingCycle, count: row._count._all })),
      revenueByPlan: revenueBreakdown.reduce((items, row) => {
        const existing = items.find((item) => item.planId === row.planId);
        if (existing) Object.assign(existing, { gross: existing.gross + row.gross, refunds: existing.refunds + row.refunds, net: existing.net + row.net });
        else items.push({ planId: row.planId, name: row.plan, gross: row.gross, refunds: row.refunds, net: row.net });
        return items;
      }, []),
      revenueByBillingCycle: ["monthly", "yearly"].map((billingCycle) => ({ name: billingCycle, gross: revenueBreakdown.filter((row) => row.billingCycle === billingCycle).reduce((sum, row) => sum + row.gross, 0), refunds: revenueBreakdown.filter((row) => row.billingCycle === billingCycle).reduce((sum, row) => sum + row.refunds, 0), net: revenueBreakdown.filter((row) => row.billingCycle === billingCycle).reduce((sum, row) => sum + row.net, 0) })),
      paymentStatuses: allStatuses.map((status) => ({ status, count: paymentStatusCounts[status] || 0, amount: paymentStatusAmounts[status] || 0 })),
      applications: applications.map((row) => ({ status: row.status, count: row._count._all })),
      emailDelivery: ["delivered", "failed", "pending", "processing"].map((status) => ({ status, count: emailCountMap[status] || 0 })),
    }, activity: { platformNotifications: notificationCount, emailDeliveryTotal: emailTotal, emailDeliverySuccessRate: emailTotal ? percentage(emailCountMap.delivered || 0, emailTotal) : null, recent: recentActivity },
    filterOptions: { gyms, plans },
    limitations: ["Historical MRR, churn, renewal, and upgrade trends need dated subscription and plan snapshots. Current records do not retain those transitions.", "Trial conversion uses expired trial records with a captured payment on or after the recorded trial end. Trials that have not ended are excluded."],
    });
  } catch (error) { return next(error); }
};

const gymPaymentWhere = (gymId, filters, range, { paid = false } = {}) => {
  const where = { gymId };
  if (filters.planId) where.planId = filters.planId;
  if (filters.method) where.method = filters.method;
  if (filters.paymentStatus) where.status = filters.paymentStatus;
  if (paid) where.paidAt = { gte: range.startAt, lt: range.endAt };
  else where.createdAt = { gte: range.startAt, lt: range.endAt };
  return where;
};

const gymPaymentTrend = async (gymId, filters, range) => {
  const paidConditions = [Prisma.sql`payment."gymId" = ${gymId}`, Prisma.sql`payment."paidAt" >= ${range.startAt}`, Prisma.sql`payment."paidAt" < ${range.endAt}`, Prisma.sql`payment.status IN ('captured', 'refunded', 'partially_refunded')`];
  const refundConditions = [Prisma.sql`payment."gymId" = ${gymId}`, Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") >= ${range.startAt}`, Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") < ${range.endAt}`, Prisma.sql`payment.status IN ('refunded', 'partially_refunded')`];
  for (const conditions of [paidConditions, refundConditions]) {
    if (filters.planId) conditions.push(Prisma.sql`payment."planId" = ${filters.planId}`);
    if (filters.method) conditions.push(Prisma.sql`payment.method = ${filters.method}::"PaymentMethod"`);
    if (filters.paymentStatus) conditions.push(Prisma.sql`payment.status = ${filters.paymentStatus}::"PaymentStatus"`);
  }
  const paidWhere = Prisma.join(paidConditions, " AND ");
  const refundWhere = Prisma.join(refundConditions, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    WITH revenue_rows AS (
      SELECT date_trunc(${range.bucket}, payment."paidAt")::date AS date, SUM(payment.amount) AS gross, 0::numeric AS refunds
      FROM "Payment" payment WHERE ${paidWhere} GROUP BY 1
      UNION ALL
      SELECT date_trunc(${range.bucket}, COALESCE(payment."refundedAt", payment."paidAt"))::date AS date, 0::numeric AS gross,
        SUM(COALESCE(payment."refundAmount", CASE WHEN payment.status = 'refunded' THEN payment.amount ELSE 0 END)) AS refunds
      FROM "Payment" payment WHERE ${refundWhere} GROUP BY 1
    )
    SELECT date::text AS date, SUM(gross) AS gross, SUM(refunds) AS refunds, SUM(gross - refunds) AS net
    FROM revenue_rows GROUP BY date ORDER BY date
  `).then((rows) => rows.map((row) => ({ date: row.date, gross: asNumber(row.gross), refunds: asNumber(row.refunds), net: asNumber(row.net) })));
};

const gymRevenueSummary = async (gymId, filters, range, start = range.startAt, end = range.endAt) => {
  const successfulStatuses = ["captured", "refunded", "partially_refunded"];
  if (filters.paymentStatus && !successfulStatuses.includes(filters.paymentStatus)) return { gross: 0, refunds: 0, net: 0 };
  const paidConditions = [Prisma.sql`payment."gymId" = ${gymId}`, Prisma.sql`payment."paidAt" >= ${start}`, Prisma.sql`payment."paidAt" < ${end}`, Prisma.sql`payment.status IN ('captured', 'refunded', 'partially_refunded')`];
  const refundConditions = [Prisma.sql`payment."gymId" = ${gymId}`, Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") >= ${start}`, Prisma.sql`COALESCE(payment."refundedAt", payment."paidAt") < ${end}`, Prisma.sql`payment.status IN ('refunded', 'partially_refunded')`];
  for (const conditions of [paidConditions, refundConditions]) {
    if (filters.planId) conditions.push(Prisma.sql`payment."planId" = ${filters.planId}`);
    if (filters.method) conditions.push(Prisma.sql`payment.method = ${filters.method}::"PaymentMethod"`);
    if (filters.paymentStatus) conditions.push(Prisma.sql`payment.status = ${filters.paymentStatus}::"PaymentStatus"`);
  }
  const paidWhere = Prisma.join(paidConditions, " AND ");
  const refundWhere = Prisma.join(refundConditions, " AND ");
  const [row] = await prisma.$queryRaw(Prisma.sql`
    SELECT (SELECT COALESCE(SUM(payment.amount), 0) FROM "Payment" payment WHERE ${paidWhere}) AS gross,
      (SELECT COALESCE(SUM(COALESCE(payment."refundAmount", CASE WHEN payment.status = 'refunded' THEN payment.amount ELSE 0 END)), 0) FROM "Payment" payment WHERE ${refundWhere}) AS refunds
  `);
  const gross = asNumber(row.gross);
  const refunds = asNumber(row.refunds);
  return { gross, refunds, net: gross - refunds };
};

const gymMemberTrend = async (gymId, filters, range) => {
  const conditions = [Prisma.sql`"gymId" = ${gymId}`, Prisma.sql`"joiningDate" >= ${range.startAt}`, Prisma.sql`"joiningDate" < ${range.endAt}`];
  if (filters.planId) conditions.push(Prisma.sql`"id" IN (SELECT membership."memberId" FROM "Membership" membership WHERE membership."gymId" = ${gymId} AND membership."planId" = ${filters.planId})`);
  const where = Prisma.join(conditions, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    SELECT date_trunc(${range.bucket}, "joiningDate" AT TIME ZONE ${range.timeZone})::date::text AS date, COUNT(*)::int AS count
    FROM "Member" WHERE ${where} GROUP BY 1 ORDER BY 1
  `).then((rows) => rows.map((row) => ({ date: row.date, count: row.count })));
};

const gymAttendanceCohort = async (gymId, filters, range, rangeEnd) => {
  const conditions = [Prisma.sql`attendance."gymId" = ${gymId}`, Prisma.sql`attendance."attendanceDate" >= ${range.fromDate}::date`, Prisma.sql`attendance."attendanceDate" < ${rangeEnd}::date`, Prisma.sql`attendance.status IN ('present', 'late')`];
  if (filters.planId) conditions.push(Prisma.sql`attendance."memberId" IN (SELECT membership."memberId" FROM "Membership" membership WHERE membership."gymId" = ${gymId} AND membership."planId" = ${filters.planId})`);
  const where = Prisma.join(conditions, " AND ");
  const [row] = await prisma.$queryRaw(Prisma.sql`
    SELECT COUNT(DISTINCT attendance."memberId")::int AS visitors,
      COUNT(DISTINCT attendance."memberId") FILTER (WHERE EXISTS (
        SELECT 1 FROM "Attendance" prior
        WHERE prior."gymId" = attendance."gymId" AND prior."memberId" = attendance."memberId"
          AND prior."attendanceDate" < ${range.fromDate}::date AND prior.status IN ('present', 'late')
      ))::int AS returning
    FROM "Attendance" attendance WHERE ${where}
  `);
  const visitors = row.visitors || 0;
  const returning = row.returning || 0;
  return { visitors, returning, firstVisit: visitors - returning };
};

const gymAttendanceByHour = (gymId, filters, range, rangeEnd) => {
  const conditions = [Prisma.sql`attendance."gymId" = ${gymId}`, Prisma.sql`attendance."attendanceDate" >= ${range.fromDate}::date`, Prisma.sql`attendance."attendanceDate" < ${rangeEnd}::date`, Prisma.sql`attendance.status IN ('present', 'late')`];
  if (filters.planId) conditions.push(Prisma.sql`attendance."memberId" IN (SELECT membership."memberId" FROM "Membership" membership WHERE membership."gymId" = ${gymId} AND membership."planId" = ${filters.planId})`);
  const where = Prisma.join(conditions, " AND ");
  return prisma.$queryRaw(Prisma.sql`
    SELECT EXTRACT(HOUR FROM (attendance."checkInAt" AT TIME ZONE ${range.timeZone}))::int AS hour, COUNT(*)::int AS count
    FROM "Attendance" attendance WHERE ${where} GROUP BY hour ORDER BY hour
  `).then((rows) => rows.map((row) => ({ hour: Number(row.hour), count: row.count })));
};

const getGymAnalytics = async (req, res, next) => {
  try {
    const parsed = parseQuery(req, res, req.gym.timezone || "Asia/Kolkata", "gym");
    if (parsed.response) return parsed.response;
    const { filters, range } = parsed;
    const gymId = req.gym.id;
    const now = new Date();
    const localToday = getLocalDate(now, range.timeZone);
    const memberWhere = { gymId };
    if (filters.planId) memberWhere.memberships = { some: { planId: filters.planId } };
    const membershipWhere = { gymId, ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.membershipStatus ? { status: filters.membershipStatus } : {}) };
    const payWhere = gymPaymentWhere(gymId, filters, range);
    const terminalStatuses = ["captured", "refunded", "partially_refunded"];
    const terminalPaymentWhere = { ...gymPaymentWhere(gymId, filters, range, { paid: true }), status: filters.paymentStatus
      ? terminalStatuses.includes(filters.paymentStatus) ? filters.paymentStatus : { in: [] }
      : { in: terminalStatuses } };
    const dayAfterRangeEnd = new Date(`${range.toDate}T00:00:00.000Z`);
    dayAfterRangeEnd.setUTCDate(dayAfterRangeEnd.getUTCDate() + 1);
    const attendanceWhere = { gymId, attendanceDate: { gte: new Date(`${range.fromDate}T00:00:00.000Z`), lt: dayAfterRangeEnd }, status: { in: ["present", "late"] } };
    const enquiryWhere = { gymId, createdAt: { gte: range.startAt, lt: range.endAt }, ...(filters.planId ? { interestedPlanId: filters.planId } : {}) };

    const cancelledMembershipsQuery = filters.membershipStatus && filters.membershipStatus !== "cancelled" ? Promise.resolve(0) : prisma.membership.count({ where: { ...membershipWhere, status: "cancelled" } });
    const activeMembershipsQuery = filters.membershipStatus && filters.membershipStatus !== "active" ? Promise.resolve(0) : prisma.membership.count({ where: { ...membershipWhere, status: "active", startDate: { lte: now }, endDate: { gte: now } } });
    const expiringMembershipsQuery = filters.membershipStatus && filters.membershipStatus !== "active" ? Promise.resolve(0) : prisma.membership.count({ where: { ...membershipWhere, status: "active", endDate: { gte: now, lte: new Date(now.getTime() + 30 * 86400000) } } });
    const pendingPaymentsQuery = filters.paymentStatus && !["created", "authorized"].includes(filters.paymentStatus) ? Promise.resolve(0) : prisma.payment.count({ where: { ...payWhere, status: { in: ["created", "authorized"] } } });
    const failedPaymentsQuery = filters.paymentStatus && filters.paymentStatus !== "failed" ? Promise.resolve(0) : prisma.payment.count({ where: { ...payWhere, status: "failed" } });
    const pendingPaymentAmountQuery = filters.paymentStatus && !["created", "authorized"].includes(filters.paymentStatus) ? Promise.resolve({ _sum: { amount: 0 } }) : prisma.payment.aggregate({ where: { gymId, status: { in: ["created", "authorized"] }, ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.method ? { method: filters.method } : {}) }, _sum: { amount: true } });
    const [totalMembers, activeMembers, inactiveMembers, newMembers, staffCount, expiringMemberships, expiredMemberships, cancelledMemberships,
      activeMemberships, membershipPlanGroups, membershipSales, attendanceDays,
      paymentsByStatus, revenueSummary, previousRevenue, paymentByMethod, paymentByChannel, paymentsByPlan, attendanceHours,
      pendingPayments, failedPayments, pendingPaymentAmount, attendanceToday, attendanceMonth, attendancePeak,
      enquiryStatuses, enquiriesByPlan, enquiryTotal, membersTrend, revenueTrend, attendanceCohort, plans] = await Promise.all([
      prisma.member.count({ where: memberWhere }),
      prisma.member.count({ where: { ...memberWhere, status: "active" } }),
      prisma.member.count({ where: { ...memberWhere, status: { in: ["inactive", "blocked"] } } }),
      prisma.member.count({ where: { ...memberWhere, joiningDate: { gte: range.startAt, lt: range.endAt } } }),
      prisma.user.count({ where: { gymId, role: "GYM_STAFF", status: "active" } }),
      expiringMembershipsQuery,
      prisma.membership.count({ where: { ...membershipWhere, OR: [{ status: "expired" }, { endDate: { lt: now } }] } }),
      cancelledMembershipsQuery,
      activeMembershipsQuery,
      prisma.membership.groupBy({ by: ["planId"], where: { ...membershipWhere, createdAt: { gte: range.startAt, lt: range.endAt } }, _count: { _all: true }, _sum: { price: true } }),
      prisma.membership.count({ where: { ...membershipWhere, createdAt: { gte: range.startAt, lt: range.endAt } } }),
      prisma.attendance.groupBy({ by: ["attendanceDate"], where: attendanceWhere, _count: { _all: true } }),
      prisma.payment.groupBy({ by: ["status"], where: payWhere, _count: { _all: true }, _sum: { amount: true } }),
      gymRevenueSummary(gymId, filters, range),
      gymRevenueSummary(gymId, filters, range, range.previousStartAt, range.previousEndAt),
      prisma.payment.groupBy({ by: ["method"], where: terminalPaymentWhere, _count: { _all: true }, _sum: { amount: true } }),
      prisma.payment.groupBy({ by: ["provider", "method"], where: terminalPaymentWhere, _sum: { amount: true } }),
      prisma.payment.groupBy({ by: ["planId"], where: terminalPaymentWhere, _count: { _all: true }, _sum: { amount: true } }),
      gymAttendanceByHour(gymId, filters, range, dayAfterRangeEnd),
      pendingPaymentsQuery,
      failedPaymentsQuery,
      pendingPaymentAmountQuery,
      prisma.attendance.count({ where: { gymId, attendanceDate: new Date(`${localToday}T00:00:00.000Z`), status: { in: ["present", "late"] } } }),
      prisma.attendance.count({ where: { gymId, attendanceDate: { gte: new Date(`${localToday.slice(0, 7)}-01T00:00:00.000Z`), lte: new Date(`${localToday}T00:00:00.000Z`) }, status: { in: ["present", "late"] } } }),
      prisma.attendance.groupBy({ by: ["attendanceDate"], where: attendanceWhere, _count: { _all: true }, orderBy: { _count: { attendanceDate: "desc" } }, take: 1 }),
      prisma.enquiry.groupBy({ by: ["status"], where: enquiryWhere, _count: { _all: true } }),
      prisma.enquiry.groupBy({ by: ["interestedPlanId"], where: { ...enquiryWhere, interestedPlanId: { not: null } }, _count: { _all: true } }),
      prisma.enquiry.count({ where: enquiryWhere }),
      gymMemberTrend(gymId, filters, range),
      gymPaymentTrend(gymId, filters, range),
      gymAttendanceCohort(gymId, filters, range, dayAfterRangeEnd),
      prisma.membershipPlan.findMany({ where: { gymId }, select: { id: true, name: true, type: true, price: true, durationUnit: true, durationValue: true }, orderBy: { name: "asc" } }),
    ]);

    const enquiryCounts = countRows(enquiryStatuses, "status");
    const planById = new Map(plans.map((plan) => [plan.id, plan]));
    const gross = revenueSummary.gross;
    const dailyAttendance = attendanceDays.map((row) => ({ date: row.attendanceDate.toISOString().slice(0, 10), count: row._count._all }));
    const attendanceTrend = completeSeries(range, dailyAttendance, ["count"]);
    const memberGrowthTrend = completeSeries(range, membersTrend, ["count"]);
    const netRevenueTrend = completeSeries(range, revenueTrend, ["gross", "refunds", "net"]);
    const conversionRate = enquiryTotal ? percentage(enquiryCounts.converted || 0, enquiryTotal) : null;
    const dailyAvgAttendance = Number((dailyAttendance.reduce((sum, row) => sum + row.count, 0) / countCalendarDays(range.fromDate, range.toDate)).toFixed(1));
    const peakHour = attendanceHours.reduce((peak, row) => !peak || row.count > peak.count ? row : peak, null);
    const paymentStatusRows = ["created", "authorized", "captured", "failed", "refunded", "partially_refunded"].map((status) => ({ status, count: countRows(paymentsByStatus, "status")[status] || 0, amount: moneyRows(paymentsByStatus, "status")[status] || 0 }));
    const methodNames = { cash: "Cash", upi: "UPI", card: "Online / card" };
    const hourLabel = (hour) => hour === 0 ? "12 AM" : hour < 12 ? `${hour} AM` : hour === 12 ? "12 PM" : `${hour - 12} PM`;
    const cashCollections = paymentByChannel.filter((row) => row.provider === "manual" && row.method === "cash").reduce((sum, row) => sum + asNumber(row._sum.amount), 0);
    const upiCollections = paymentByChannel.filter((row) => row.method === "upi").reduce((sum, row) => sum + asNumber(row._sum.amount), 0);
    const onlineCollections = paymentByChannel.filter((row) => row.provider === "razorpay").reduce((sum, row) => sum + asNumber(row._sum.amount), 0);

    return res.json({ success: true, range, filters, gym: { id: gymId, name: req.gym.gymName, logo: req.gym.logo || null }, metrics: {
      totalMembers, activeMembers, inactiveMembers, newMembers, expiringMemberships, expiredMemberships,
      totalStaff: staffCount,
      attendanceToday, attendanceThisMonth: attendanceMonth, activeMemberships,
      membershipSales,
      monthlyMembershipSales: plans.filter((plan) => plan.type === "monthly").reduce((sum, plan) => sum + (membershipPlanGroups.find((row) => row.planId === plan.id)?._count._all || 0), 0),
      yearlyMembershipSales: plans.filter((plan) => plan.type === "yearly").reduce((sum, plan) => sum + (membershipPlanGroups.find((row) => row.planId === plan.id)?._count._all || 0), 0),
      membershipRenewals: null,
      firstVisitMembers: attendanceCohort.firstVisit, returningMembers: attendanceCohort.returning,
      newEnquiries: enquiryCounts.new || 0, totalEnquiries: enquiryTotal,
      enquiryConversionRate: conversionRate, grossCollections: gross, refunds: revenueSummary.refunds,
      cashCollections, upiCollections, onlineCollections,
      netCollections: revenueSummary.net, revenueGrowthRate: previousRevenue.net ? percentage(revenueSummary.net - previousRevenue.net, previousRevenue.net) : null,
      previousPeriodNetCollections: previousRevenue.net, pendingPayments, pendingPaymentAmount: asNumber(pendingPaymentAmount._sum.amount), failedPayments,
      outstandingMembershipFees: null,
      averageRevenuePerMember: activeMembers ? Number((revenueSummary.net / activeMembers).toFixed(2)) : null,
      averageDailyAttendance: dailyAvgAttendance, peakAttendanceDay: attendancePeak[0] ? attendancePeak[0].attendanceDate.toISOString().slice(0, 10) : null,
      peakAttendanceHour: peakHour ? hourLabel(peakHour.hour) : null,
      retentionRate: null, renewalRate: null,
    }, series: { revenue: netRevenueTrend, attendance: attendanceTrend, memberGrowth: memberGrowthTrend },
    breakdowns: {
      membershipStatuses: [{ status: "active", count: activeMemberships }, { status: "expired", count: expiredMemberships }, { status: "cancelled", count: cancelledMemberships }],
      membershipSalesByPlan: membershipPlanGroups.map((row) => ({ planId: row.planId, name: planById.get(row.planId)?.name || "Unavailable plan", count: row._count._all, amount: asNumber(row._sum.price) })),
      revenueByPlan: paymentsByPlan.map((row) => ({ planId: row.planId, plan: planById.get(row.planId)?.name || "Unavailable plan", count: row._count._all, amount: asNumber(row._sum.amount) })),
      paymentMethods: paymentByMethod.map((row) => ({ method: row.method, label: methodNames[row.method] || "Unspecified", count: row._count._all, amount: asNumber(row._sum.amount) })),
      paymentStatuses: paymentStatusRows,
      attendanceByHour: attendanceHours.map((row) => ({ hour: row.hour, name: hourLabel(row.hour), count: row.count })),
      enquiries: ["new", "contacted", "converted", "lost"].map((status) => ({ status, name: status, count: enquiryCounts[status] || 0 })),
      enquiryPlans: enquiriesByPlan.map((row) => ({ planId: row.interestedPlanId, plan: planById.get(row.interestedPlanId)?.name || "Unavailable plan", count: row._count._all })),
    }, filterOptions: { plans }, limitations: [
      "Trainer records are not modeled in the current database. Active staff users are counted separately.",
      "Membership cancellations, renewals, retention, and outstanding fees cannot be derived reliably because membership payment allocation and status history are not retained.",
    ] });
  } catch (error) { return next(error); }
};

const csvCell = (value) => {
  const text = String(value ?? "");
  const spreadsheetSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
};
const createCsv = (title, range, columns, rows, notice) => [
  [csvCell(title)].join(","),
  [csvCell(`Date range: ${range.fromDate} to ${range.toDate}`)].join(","),
  ...(notice ? [[csvCell(notice)].join(",")] : []),
  columns.map((column) => csvCell(column.label)).join(","),
  ...rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(",")),
].join("\r\n");

const createPdf = (title, range, brand, columns, rows, notice) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: "A4", margin: 42, info: { Title: title, Author: brand } });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  doc.on("end", () => resolve(Buffer.concat(chunks)));
  doc.on("error", reject);
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#b38325").text(brand);
  doc.moveDown(0.4).fontSize(15).fillColor("#161616").text(title);
  doc.moveDown(0.3).font("Helvetica").fontSize(9).fillColor("#555").text(`Date range: ${range.fromDate} to ${range.toDate}`);
  if (notice) doc.moveDown(0.3).fillColor("#8a5a00").text(notice);
  doc.moveDown(1);
  rows.forEach((row, index) => {
    const text = columns.map((column) => `${column.label}: ${row[column.key] ?? ""}`).join("   |   ");
    if (doc.y > 735) doc.addPage();
    doc.font(index === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor("#222").text(text, { width: 510 });
    doc.moveDown(0.3);
  });
  if (!rows.length) doc.font("Helvetica").fontSize(10).fillColor("#555").text("No records match the selected filters.");
  doc.end();
});

const reportDefinitions = {
  gym: {
    members: { title: "Member report", permission: "members:view" },
    attendance: { title: "Attendance report", permission: "attendance:view" },
    revenue: { title: "Revenue report", permission: "reports:view" },
    payments: { title: "Payment report", permission: "payments:view" },
    memberships: { title: "Membership report", permission: "memberships:view" },
    enquiries: { title: "Enquiry report", permission: "enquiries:view" },
  },
  platform: {
    revenue: { title: "Platform revenue report" },
    gyms: { title: "Gym registrations report" },
    subscriptions: { title: "Subscription analytics report" },
    payments: { title: "SaaS payment report" },
    growth: { title: "Gym growth report" },
  },
};

const getReportRows = async (req, mode, kind, filters, range, take, skip) => {
  const gymId = mode === "gym" ? req.gym.id : undefined;
  const dateRange = { gte: range.startAt, lt: range.endAt };
  if (mode === "gym") {
    if (kind === "members") {
      const membershipFilter = { ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.membershipStatus ? { status: filters.membershipStatus } : {}) };
      const where = { gymId, joiningDate: dateRange, ...(Object.keys(membershipFilter).length ? { memberships: { some: membershipFilter } } : {}) };
      const [data, total] = await Promise.all([prisma.member.findMany({ where, skip, take, orderBy: { joiningDate: "desc" }, select: { memberCode: true, status: true, joiningDate: true, user: { select: { name: true, email: true, phone: true } } } }), prisma.member.count({ where })]);
      return { total, columns: [{ key: "name", label: "Member" }, { key: "memberCode", label: "Member code" }, { key: "email", label: "Email" }, { key: "phone", label: "Phone" }, { key: "status", label: "Status" }, { key: "joiningDate", label: "Joined" }], rows: data.map((item) => ({ ...item.user, memberCode: item.memberCode, status: item.status, joiningDate: item.joiningDate.toISOString().slice(0, 10) })) };
    }
    if (kind === "attendance") {
      const afterRangeEnd = new Date(`${range.toDate}T00:00:00.000Z`);
      afterRangeEnd.setUTCDate(afterRangeEnd.getUTCDate() + 1);
      const where = { gymId, attendanceDate: { gte: new Date(`${range.fromDate}T00:00:00.000Z`), lt: afterRangeEnd }, status: { in: ["present", "late"] } };
      if (filters.planId) where.member = { memberships: { some: { planId: filters.planId } } };
      const [data, total] = await Promise.all([prisma.attendance.findMany({ where, skip, take, orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }], select: { attendanceDate: true, checkInAt: true, status: true, method: true, member: { select: { memberCode: true } } } }), prisma.attendance.count({ where })]);
      return { total, columns: [{ key: "memberCode", label: "Member code" }, { key: "attendanceDate", label: "Date" }, { key: "checkInAt", label: "Check-in" }, { key: "status", label: "Status" }, { key: "method", label: "Method" }], rows: data.map((item) => ({ memberCode: item.member.memberCode, attendanceDate: item.attendanceDate.toISOString().slice(0, 10), checkInAt: item.checkInAt.toISOString(), status: item.status, method: item.method })) };
    }
    if (kind === "payments" || kind === "revenue") {
      const where = gymPaymentWhere(gymId, filters, range, { paid: kind === "revenue" });
      if (kind === "revenue") {
        where.status = filters.paymentStatus && ["captured", "refunded", "partially_refunded"].includes(filters.paymentStatus) ? filters.paymentStatus : { in: filters.paymentStatus ? [] : ["captured", "refunded", "partially_refunded"] };
        where.OR = [{ paidAt: { gte: range.startAt, lt: range.endAt } }, { refundedAt: { gte: range.startAt, lt: range.endAt } }];
        delete where.paidAt;
      }
      const isRevenue = kind === "revenue";
      const [data, total] = await Promise.all([prisma.payment.findMany({ where, skip, take, orderBy: isRevenue ? { paidAt: "desc" } : { createdAt: "desc" }, select: { status: true, method: true, amount: true, refundAmount: true, currency: true, paidAt: true, refundedAt: true, createdAt: true, plan: { select: { name: true } } } }), prisma.payment.count({ where })]);
      const columns = isRevenue
        ? [{ key: "date", label: "Date" }, { key: "plan", label: "Membership plan" }, { key: "method", label: "Method" }, { key: "status", label: "Status" }, { key: "gross", label: "Gross (INR)" }, { key: "refund", label: "Refund (INR)" }, { key: "net", label: "Net (INR)" }]
        : [{ key: "date", label: "Created" }, { key: "plan", label: "Membership plan" }, { key: "method", label: "Method" }, { key: "status", label: "Status" }, { key: "amount", label: "Amount" }, { key: "currency", label: "Currency" }];
      return { total, columns, rows: data.map((item) => {
        const paidInRange = item.paidAt && item.paidAt >= range.startAt && item.paidAt < range.endAt;
        const effectiveRefundDate = item.refundedAt || item.paidAt;
        const refundInRange = ["refunded", "partially_refunded"].includes(item.status) && effectiveRefundDate && effectiveRefundDate >= range.startAt && effectiveRefundDate < range.endAt;
        const gross = paidInRange ? asNumber(item.amount) : 0;
        const refund = refundInRange ? (item.refundAmount == null && item.status === "refunded" ? asNumber(item.amount) : asNumber(item.refundAmount)) : 0;
        const date = (paidInRange ? item.paidAt : refundInRange ? effectiveRefundDate : item.createdAt)?.toISOString() || "";
        const base = { date, plan: item.plan.name, method: item.method || "unspecified", status: item.status };
        return isRevenue ? { ...base, gross: gross.toFixed(2), refund: refund.toFixed(2), net: (gross - refund).toFixed(2) }
          : { ...base, amount: asNumber(item.amount).toFixed(2), currency: item.currency };
      }) };
    }
    if (kind === "memberships") {
      const where = { gymId, createdAt: dateRange, ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.membershipStatus ? { status: filters.membershipStatus } : {}) };
      const [data, total] = await Promise.all([prisma.membership.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, select: { status: true, startDate: true, endDate: true, price: true, plan: { select: { name: true } }, member: { select: { memberCode: true } } } }), prisma.membership.count({ where })]);
      return { total, columns: [{ key: "memberCode", label: "Member code" }, { key: "plan", label: "Plan" }, { key: "status", label: "Status" }, { key: "startDate", label: "Start" }, { key: "endDate", label: "End" }, { key: "price", label: "Price (INR)" }], rows: data.map((item) => ({ memberCode: item.member.memberCode, plan: item.plan.name, status: item.status, startDate: item.startDate.toISOString().slice(0, 10), endDate: item.endDate.toISOString().slice(0, 10), price: asNumber(item.price).toFixed(2) })) };
    }
    if (kind === "enquiries") {
      const where = { gymId, createdAt: dateRange, ...(filters.planId ? { interestedPlanId: filters.planId } : {}) };
      const [data, total] = await Promise.all([prisma.enquiry.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, select: { name: true, phone: true, email: true, source: true, status: true, createdAt: true, interestedPlan: { select: { name: true } } } }), prisma.enquiry.count({ where })]);
      return { total, columns: [{ key: "name", label: "Name" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "status", label: "Status" }, { key: "source", label: "Source" }, { key: "plan", label: "Selected plan" }, { key: "createdAt", label: "Created" }], rows: data.map((item) => ({ name: item.name, phone: item.phone, email: item.email || "", source: item.source, status: item.status, plan: item.interestedPlan?.name || "", createdAt: item.createdAt.toISOString() })) };
    }
  } else {
    const gymWhere = platformGymWhere(filters);
    const subscriptionWhere = platformSubscriptionWhere(filters);
    if (kind === "gyms" || kind === "growth") {
      const where = { ...gymWhere, createdAt: dateRange };
      const [data, total] = await Promise.all([prisma.gym.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, select: { gymName: true, slug: true, status: true, createdAt: true } }), prisma.gym.count({ where })]);
      return { total, columns: [{ key: "gymName", label: "Gym" }, { key: "slug", label: "Slug" }, { key: "status", label: "Status" }, { key: "createdAt", label: "Registered" }], rows: data.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })) };
    }
    if (kind === "subscriptions") {
      const where = { ...subscriptionWhere, createdAt: dateRange };
      const [data, total] = await Promise.all([prisma.saasSubscription.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, select: { status: true, billingCycle: true, trialEndAt: true, currentPeriodEnd: true, createdAt: true, gym: { select: { gymName: true } }, plan: { select: { name: true } } } }), prisma.saasSubscription.count({ where })]);
      return { total, columns: [{ key: "gym", label: "Gym" }, { key: "plan", label: "Plan" }, { key: "status", label: "Status" }, { key: "billingCycle", label: "Cycle" }, { key: "trialEnd", label: "Trial ends" }, { key: "periodEnd", label: "Current period ends" }], rows: data.map((item) => ({ gym: item.gym.gymName, plan: item.plan.name, status: item.status, billingCycle: item.billingCycle, trialEnd: item.trialEndAt?.toISOString().slice(0, 10) || "", periodEnd: item.currentPeriodEnd?.toISOString().slice(0, 10) || "" })) };
    }
    if (kind === "payments" || kind === "revenue") {
      const where = { createdAt: dateRange, ...(filters.gymId ? { gymId: filters.gymId } : {}), invoice: { is: { ...(filters.planId ? { planId: filters.planId } : {}), ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}), ...(filters.status ? { subscription: { is: { status: filters.status } } } : {}) } } };
      if (kind === "revenue") {
        where.OR = [{ status: { in: ["captured", "refunded"] }, paidAt: dateRange }, { status: "refunded", refundedAt: dateRange }];
        delete where.createdAt;
      }
      const [data, total] = await Promise.all([prisma.platformPayment.findMany({ where, skip, take, orderBy: { paidAt: "desc" }, select: { status: true, amount: true, refundAmount: true, currency: true, paidAt: true, refundedAt: true, createdAt: true, gym: { select: { gymName: true } }, invoice: { select: { invoiceNumber: true, billingCycle: true, plan: { select: { name: true } } } } } }), prisma.platformPayment.count({ where })]);
      const columns = kind === "revenue"
        ? [{ key: "gym", label: "Gym" }, { key: "invoice", label: "Invoice" }, { key: "plan", label: "SaaS plan" }, { key: "cycle", label: "Cycle" }, { key: "status", label: "Status" }, { key: "gross", label: "Gross (INR)" }, { key: "refund", label: "Refund (INR)" }, { key: "net", label: "Net (INR)" }, { key: "date", label: "Date" }]
        : [{ key: "gym", label: "Gym" }, { key: "invoice", label: "Invoice" }, { key: "plan", label: "SaaS plan" }, { key: "cycle", label: "Cycle" }, { key: "status", label: "Status" }, { key: "amount", label: "Amount (INR)" }, { key: "date", label: "Date" }];
      return { total, columns, rows: data.map((item) => {
        const paidInRange = item.paidAt && item.paidAt >= range.startAt && item.paidAt < range.endAt;
        const effectiveRefundDate = item.refundedAt || item.paidAt;
        const refundInRange = item.status === "refunded" && effectiveRefundDate && effectiveRefundDate >= range.startAt && effectiveRefundDate < range.endAt;
        const gross = paidInRange ? asNumber(item.amount) : 0;
        const refund = refundInRange ? asNumber(item.refundAmount == null ? item.amount : item.refundAmount) : 0;
        const base = { gym: item.gym.gymName, invoice: item.invoice.invoiceNumber, plan: item.invoice.plan.name, cycle: item.invoice.billingCycle, status: item.status };
        if (kind === "revenue") return { ...base, gross: gross.toFixed(2), refund: refund.toFixed(2), net: (gross - refund).toFixed(2), date: (paidInRange ? item.paidAt : refundInRange ? effectiveRefundDate : item.createdAt).toISOString() };
        return { ...base, amount: asNumber(item.amount).toFixed(2), date: (item.paidAt || item.createdAt).toISOString() };
      }) };
    }
  }
  return null;
};

const getAnalyticsReport = (mode, permittedPermission) => async (req, res, next) => {
  try {
    const parsed = parseQuery(req, res, mode === "gym" ? req.gym.timezone || "Asia/Kolkata" : "Asia/Kolkata", mode);
    if (parsed.response) return parsed.response;
    const { filters, range } = parsed;
    const kind = req.params.reportType;
    const definition = reportDefinitions[mode][kind];
    if (!definition) return res.status(404).json({ success: false, message: "Analytics report not found." });
    if (definition.permission && req.user.role !== "GYM_OWNER" && !req.user.permissions.includes(definition.permission)) return res.status(403).json({ success: false, message: "You do not have permission to export this report." });
    const exporting = filters.format !== "json";
    const take = exporting ? (filters.format === "pdf" ? 500 : 10000) : filters.limit;
    const skip = exporting ? 0 : (filters.page - 1) * filters.limit;
    const result = await getReportRows(req, mode, kind, filters, range, take, skip);
    if (!result) return res.status(404).json({ success: false, message: "Analytics report not found." });
    const exportNotice = exporting && result.total > take ? `Showing the first ${take.toLocaleString("en-IN")} of ${result.total.toLocaleString("en-IN")} matching records. Narrow the filters to export all records.` : null;
    const title = definition.title;
    const brand = mode === "gym" ? req.gym.gymName : "Fitness Sphere";
    if (filters.format === "csv") {
      const csv = createCsv(title, range, result.columns, result.rows, exportNotice);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${kind}-report-${range.fromDate}-${range.toDate}.csv"`);
      return res.send(`\uFEFF${csv}`);
    }
    if (filters.format === "pdf") {
      const pdf = await createPdf(title, range, brand, result.columns, result.rows, exportNotice);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${kind}-report-${range.fromDate}-${range.toDate}.pdf"`);
      return res.send(pdf);
    }
    return res.json({ success: true, report: { type: kind, title, range, page: filters.page, limit: filters.limit, total: result.total, pages: Math.max(1, Math.ceil(result.total / filters.limit)), columns: result.columns, rows: result.rows } });
  } catch (error) { return next(error); }
};

module.exports = { getAnalyticsReport, getGymAnalytics, getPlatformAnalytics };
