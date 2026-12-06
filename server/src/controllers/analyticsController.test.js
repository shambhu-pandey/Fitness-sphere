const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { getAnalyticsReport, getGymAnalytics, getPlatformAnalytics } = require("./analyticsController");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const otherGymId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const userId = "cccccccccccccccccccccccc";
const failNext = (error) => { if (error) throw error; };

const createGymRequest = (query = {}) => ({
  gym: { id: gymId, gymName: "North Gym", timezone: "Asia/Kolkata", logo: "" },
  user: { id: userId, role: "GYM_OWNER", permissions: [] },
  params: {},
  query,
});

test("gym analytics always scopes database reads to the authenticated tenant", async (t) => {
  for (const delegate of [prisma.member, prisma.user, prisma.membership, prisma.attendance, prisma.payment, prisma.enquiry, prisma.membershipPlan]) {
    for (const method of ["count", "groupBy", "aggregate", "findMany"]) {
      if (typeof delegate[method] === "function") stubMethod(t, delegate, method, async (args) => {
        assert.equal(args.where.gymId, gymId);
        if (method === "aggregate") return { _sum: { amount: 0 } };
        if (method === "count") return 0;
        return [];
      });
    }
  }
  stubMethod(t, prisma, "$queryRaw", async (query) => {
    assert.ok(query.values.includes(gymId), "raw aggregation must use the resolved tenant id");
    if (query.sql.includes("EXTRACT(HOUR FROM")) {
      assert.ok(query.values.includes("Asia/Kolkata"), "attendance hours must use the gym timezone");
      return [{ hour: 18, count: 4 }];
    }
    if (query.sql.includes("SELECT (SELECT COALESCE(SUM(payment.amount)")) return [{ gross: 1250, refunds: 150 }];
    if (query.sql.includes('COUNT(DISTINCT attendance."memberId")')) return [{ visitors: 0, returning: 0 }];
    return [];
  });

  const res = createResponse();
  await getGymAnalytics(createGymRequest({ period: "last30" }), res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.gym.id, gymId);
  assert.equal(res.body.metrics.grossCollections, 1250);
  assert.equal(res.body.metrics.refunds, 150);
  assert.equal(res.body.metrics.netCollections, 1100);
  assert.equal(res.body.metrics.peakAttendanceHour, "6 PM");
  assert.deepEqual(res.body.breakdowns.attendanceByHour, [{ hour: 18, name: "6 PM", count: 4 }]);
});

test("gym analytics rejects platform tenant selectors before querying", async () => {
  const res = createResponse();
  await getGymAnalytics(createGymRequest({ period: "last30", gymId: otherGymId }), res, failNext);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /not supported/);
});

test("empty tenant datasets return empty trends and unavailable peak hour", async (t) => {
  for (const delegate of [prisma.member, prisma.user, prisma.membership, prisma.attendance, prisma.payment, prisma.enquiry, prisma.membershipPlan]) {
    for (const method of ["count", "groupBy", "aggregate", "findMany"]) {
      if (typeof delegate[method] === "function") stubMethod(t, delegate, method, async (args) => {
        assert.equal(args.where.gymId, gymId);
        if (method === "aggregate") return { _sum: { amount: 0 } };
        if (method === "count") return 0;
        return [];
      });
    }
  }
  stubMethod(t, prisma, "$queryRaw", async (query) => {
    assert.ok(query.values.includes(gymId));
    if (query.sql.includes("SELECT (SELECT COALESCE(SUM(payment.amount)")) return [{ gross: 0, refunds: 0 }];
    if (query.sql.includes('COUNT(DISTINCT attendance."memberId")')) return [{ visitors: 0, returning: 0 }];
    return [];
  });
  const res = createResponse();
  await getGymAnalytics(createGymRequest({ period: "last7" }), res, failNext);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.metrics.netCollections, 0);
  assert.equal(res.body.metrics.peakAttendanceHour, null);
  assert.deepEqual(res.body.series.attendance, []);
  assert.deepEqual(res.body.breakdowns.attendanceByHour, []);
});

test("platform analytics applies selected gym and plan filters and uses SaaS payment records", async (t) => {
  const planId = "dddddddddddddddddddddddd";
  for (const [delegate, method, handler] of [
    [prisma.gym, "count", (args) => { assert.equal(args.where.id, gymId); return 2; }],
    [prisma.gym, "findMany", (args) => { assert.equal(args.where.id, gymId); return [{ id: gymId, gymName: "North Gym" }]; }],
    [prisma.user, "count", (args) => { assert.equal(args.where.gymId, gymId); return 3; }],
    [prisma.member, "count", (args) => { assert.equal(args.where.gymId, gymId); return 12; }],
    [prisma.saasSubscription, "groupBy", (args) => {
      assert.equal(args.where.gymId, gymId);
      assert.equal(args.where.planId, planId);
      return args.by[0] === "status" ? [{ status: "active", _count: { _all: 2 } }]
        : args.by[0] === "planId" ? [{ planId, _count: { _all: 2 } }]
          : [{ billingCycle: "monthly", _count: { _all: 2 } }];
    }],
    [prisma.saasSubscription, "count", (args) => { assert.equal(args.where.gymId, gymId); return args.where.trialEndAt ? 1 : 0; }],
    [prisma.saasSubscription, "findMany", (args) => {
      assert.equal(args.where.gymId, gymId);
      return [{ id: "subscription", invoices: [{ billingCycle: "monthly", payments: [{ amount: 500, refundAmount: null, status: "captured" }] }] }];
    }],
    [prisma.platformInvoice, "count", (args) => { assert.equal(args.where.gymId, gymId); return args.where.status === "paid" ? 1 : 2; }],
    [prisma.platformPayment, "groupBy", (args) => { assert.equal(args.where.gymId, gymId); return [{ status: "captured", _count: { _all: 2 }, _sum: { amount: 1000 } }]; }],
    [prisma.platformPayment, "count", (args) => { assert.equal(args.where.gymId, gymId); return args.where.status === "created" ? 1 : 0; }],
    [prisma.gymApplication, "groupBy", () => [{ status: "approved", _count: { _all: 2 } }]],
    [prisma.gymApplication, "count", (args) => {
      if (args.where.AND) {
        assert.ok(JSON.stringify(args.where.AND).includes(gymId), "onboarding conversion must retain the selected gym filter");
        assert.ok(JSON.stringify(args.where.AND).includes('"isNot":null'), "onboarding conversion counts only provisioned applications");
        return 1;
      }
      assert.ok(JSON.stringify(args.where.gym).includes(gymId), "approved application count must retain the selected gym filter");
      return 1;
    }],
    [prisma.notification, "count", () => 4],
    [prisma.emailDeliveryJob, "groupBy", () => [{ status: "delivered", _count: { _all: 9 } }, { status: "failed", _count: { _all: 1 } }]],
    [prisma.platformAuditLog, "findMany", () => []],
    [prisma.saasPlan, "findMany", () => [{ id: planId, name: "Professional", code: "professional" }]],
  ]) stubMethod(t, delegate, method, async (args) => handler(args));

  stubMethod(t, prisma, "$queryRaw", async (query) => {
    assert.ok(query.values.includes(gymId), "platform query must honor the selected gym");
    assert.ok(query.values.includes(planId), "platform query must honor the selected plan");
    if (query.sql.includes('SELECT invoice."planId"')) return [{ planId, name: "Professional", billingCycle: "monthly", gross: 1000, refunds: 100 }];
    if (query.sql.includes('SELECT COUNT(*)::int AS count FROM "SaasSubscription"')) return [{ count: 1 }];
    if (query.sql.includes("WITH revenue_rows")) return [{ date: "2026-12-01", gross: 1000, refunds: 100, amount: 900 }];
    if (query.sql.includes("date_trunc")) return [{ date: "2026-12-01", count: 2 }];
    if (query.sql.includes("SELECT COALESCE(SUM(payment.amount)")) return [{ gross: 1000, refunds: 100, count: 2 }];
    return [];
  });

  const res = createResponse();
  await getPlatformAnalytics({ query: { period: "last30", gymId, planId, status: "active", billingCycle: "monthly" } }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.metrics.totalGyms, 2);
  assert.equal(res.body.metrics.mrr, 500);
  assert.equal(res.body.metrics.arr, 6000);
  assert.equal(res.body.metrics.collectedSaasRevenue, 900);
  assert.equal(res.body.metrics.trialToPaidConversionRate, 100);
  assert.equal(res.body.breakdowns.revenueByPlan[0].net, 900);
});

test("CSV exports apply tenant scope and neutralize spreadsheet formulas", async (t) => {
  let query;
  stubMethod(t, prisma.member, "findMany", async (args) => {
    query = args;
    assert.equal(args.take, 10000, "CSV export query is bounded for large datasets");
    return [{ memberCode: "M-1", status: "active", joiningDate: new Date("2026-12-01T00:00:00.000Z"), user: { name: "=SUM(1,1)", email: "member@example.test", phone: "9876543210" } }];
  });
  stubMethod(t, prisma.member, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return 10002;
  });
  const headers = {};
  const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(body) { this.body = body; return this; }, setHeader(key, value) { headers[key] = value; }, send(body) { this.body = body; return this; } };
  const handler = getAnalyticsReport("gym");
  await handler({ ...createGymRequest({ period: "custom", fromDate: "2026-12-01", toDate: "2026-12-31", membershipStatus: "active", format: "csv" }), params: { reportType: "members" } }, res, failNext);
  assert.equal(query.where.gymId, gymId);
  assert.deepEqual(query.where.memberships, { some: { status: "active" } });
  assert.equal(res.statusCode, 200);
  assert.match(headers["Content-Disposition"], /members-report-2026-12-01-2026-12-31\.csv/);
  assert.match(res.body, /'\=SUM\(1,1\)/);
  assert.match(res.body, /Date range: 2026-12-01 to 2026-12-31/);
  assert.match(res.body, /Showing the first 10,000 of 10,002 matching records/);
});

test("attendance report includes the selected end date and remains tenant scoped", async (t) => {
  let query;
  stubMethod(t, prisma.attendance, "findMany", async (args) => { query = args; return []; });
  stubMethod(t, prisma.attendance, "count", async (args) => { assert.equal(args.where.gymId, gymId); return 0; });
  const res = createResponse();
  await getAnalyticsReport("gym")({
    ...createGymRequest({ period: "custom", fromDate: "2026-12-01", toDate: "2026-12-07", format: "json" }),
    params: { reportType: "attendance" },
  }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.equal(query.where.gymId, gymId);
  assert.equal(query.where.attendanceDate.gte.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(query.where.attendanceDate.lt.toISOString(), "2026-12-08T00:00:00.000Z");
});

test("payment report uses attempt creation dates so pending and failed payments remain reportable", async (t) => {
  let query;
  stubMethod(t, prisma.payment, "findMany", async (args) => {
    query = args;
    return [{ status: "failed", method: "upi", amount: 250, refundAmount: null, currency: "INR", paidAt: null, refundedAt: null, createdAt: new Date("2026-12-03T08:00:00.000Z"), plan: { name: "Monthly" } }];
  });
  stubMethod(t, prisma.payment, "count", async (args) => { assert.equal(args.where.gymId, gymId); return 1; });
  const res = createResponse();
  await getAnalyticsReport("gym")({
    ...createGymRequest({ period: "custom", fromDate: "2026-12-01", toDate: "2026-12-07", paymentStatus: "failed" }),
    params: { reportType: "payments" },
  }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(query.where.createdAt, { gte: new Date("2026-11-30T18:30:00.000Z"), lt: new Date("2026-12-07T18:30:00.000Z") });
  assert.equal(query.where.status, "failed");
  assert.equal(res.body.report.rows[0].amount, "250.00");
});

test("revenue export reports refunds in the refund period without repeating the old gross collection", async (t) => {
  let query;
  stubMethod(t, prisma.payment, "findMany", async (args) => {
    query = args;
    return [{ status: "refunded", method: "upi", amount: 1000, refundAmount: 1000, currency: "INR", paidAt: new Date("2026-11-20T08:00:00.000Z"), refundedAt: new Date("2026-12-03T08:00:00.000Z"), createdAt: new Date("2026-11-20T08:00:00.000Z"), plan: { name: "Monthly" } }];
  });
  stubMethod(t, prisma.payment, "count", async (args) => { assert.equal(args.where.gymId, gymId); return 1; });
  const res = createResponse();
  await getAnalyticsReport("gym")({
    ...createGymRequest({ period: "custom", fromDate: "2026-12-01", toDate: "2026-12-07" }),
    params: { reportType: "revenue" },
  }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.equal(query.where.gymId, gymId);
  assert.deepEqual(query.where.OR, [
    { paidAt: { gte: new Date("2026-11-30T18:30:00.000Z"), lt: new Date("2026-12-07T18:30:00.000Z") } },
    { refundedAt: { gte: new Date("2026-11-30T18:30:00.000Z"), lt: new Date("2026-12-07T18:30:00.000Z") } },
  ]);
  assert.deepEqual(res.body.report.rows[0], {
    date: "2026-12-03T08:00:00.000Z", plan: "Monthly", method: "upi", status: "refunded", gross: "0.00", refund: "1000.00", net: "-1000.00",
  });
});

test("member report export denies staff without member view permission", async () => {
  const res = createResponse();
  await getAnalyticsReport("gym")({
    ...createGymRequest(),
    user: { id: userId, role: "GYM_STAFF", permissions: ["reports:view"] },
    params: { reportType: "members" },
  }, res, failNext);
  assert.equal(res.statusCode, 403);
});

test("PDF exports use the selected range and gym branding", async (t) => {
  let query;
  stubMethod(t, prisma.member, "findMany", async (args) => { query = args; return []; });
  stubMethod(t, prisma.member, "count", async (args) => { assert.equal(args.where.gymId, gymId); return 0; });
  const headers = {};
  const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(body) { this.body = body; return this; }, setHeader(key, value) { headers[key] = value; }, send(body) { this.body = body; return this; } };
  const handler = getAnalyticsReport("gym");
  await handler({ ...createGymRequest({ period: "custom", fromDate: "2026-12-01", toDate: "2026-12-31", format: "pdf" }), params: { reportType: "members" } }, res, failNext);
  assert.equal(query.where.gymId, gymId);
  assert.equal(query.take, 500, "PDF export query is bounded for large datasets");
  assert.equal(headers["Content-Type"], "application/pdf");
  assert.match(headers["Content-Disposition"], /members-report-2026-12-01-2026-12-31\.pdf/);
  assert.equal(res.body.subarray(0, 4).toString(), "%PDF");
});
