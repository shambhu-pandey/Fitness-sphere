const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const { getReportOverview } = require("./reportController");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";

const createRequest = (overrides = {}) => ({
  gym: { id: gymId, timezone: "Asia/Kolkata" },
  query: {},
  ...overrides,
});

const throwNext = (error) => {
  if (error) throw error;
};

test("report overview aggregates tenant-scoped metrics for the selected period", async (t) => {
  stubMethod(t, prisma.member, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    if (args.where.joiningDate?.lte) return 8;
    if (args.where.joiningDate) return 2;
    return 10;
  });
  stubMethod(t, prisma.membership, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return 6;
  });
  stubMethod(t, prisma.attendance, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return 3;
  });
  stubMethod(t, prisma.attendance, "groupBy", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return [];
  });
  stubMethod(t, prisma.payment, "aggregate", async (args) => {
    assert.equal(args.where.gymId, gymId);
    assert.equal(args.where.status, "captured");
    return { _sum: { amount: 1250.5 } };
  });
  stubMethod(t, prisma.payment, "groupBy", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return [
      { status: "captured", _count: { _all: 2 }, _sum: { amount: 1250.5 } },
      { status: "failed", _count: { _all: 1 }, _sum: { amount: 200 } },
    ];
  });
  stubMethod(t, prisma.enquiry, "groupBy", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return [
      { status: "new", _count: { _all: 2 } },
      { status: "converted", _count: { _all: 1 } },
    ];
  });

  const res = createResponse();
  await getReportOverview(createRequest({ query: { period: "month" } }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.period, "month");
  assert.equal(res.body.summary.activeMembers, 10);
  assert.equal(res.body.summary.activeMemberships, 6);
  assert.equal(res.body.summary.newMembers, 2);
  assert.equal(res.body.summary.capturedRevenue, 1250.5);
  assert.equal(res.body.summary.attendanceToday, 3);
  assert.equal(res.body.summary.attendanceRateToday, 38);
  assert.equal(res.body.summary.totalEnquiries, 3);
  assert.equal(res.body.summary.convertedEnquiries, 1);
  assert.equal(res.body.summary.enquiryConversionRate, 33);
  assert.equal(res.body.attendanceTrend.length, 30);
  assert.equal(res.body.paymentsByStatus.find((item) => item.status === "failed").count, 1);
  assert.equal(res.body.enquiriesByStatus.find((item) => item.status === "lost").count, 0);
});

test("report overview rejects unsupported periods before querying tenant data", async (t) => {
  stubMethod(t, prisma.member, "count", async () => {
    assert.fail("Invalid report periods must not query data");
  });

  const res = createResponse();
  await getReportOverview(createRequest({ query: { period: "all_time" } }), res, throwNext);
  assert.equal(res.statusCode, 400);
});
