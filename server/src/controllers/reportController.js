const { prisma } = require("../config/prisma");
const {
  addCalendarDays,
  dateFromString,
  getLocalDate,
  getTimeZone,
  localMidnightAsUtc,
} = require("../utils/gymDate");
const { reportQuerySchema } = require("../validators/reportValidator");

const ATTENDED_STATUSES = ["present", "late"];
const ENQUIRY_STATUSES = ["new", "contacted", "converted", "lost"];
const PAYMENT_STATUSES = [
  "created",
  "authorized",
  "captured",
  "failed",
  "refunded",
  "partially_refunded",
];

const monthStart = (value, monthsAgo) => {
  const date = dateFromString(value);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - monthsAgo);
  return date.toISOString().slice(0, 10);
};

const makeTrend = (period, startDate, today, rows) => {
  const counts = new Map(
    rows.map((row) => [
      row.attendanceDate.toISOString().slice(0, 10),
      row._count._all,
    ])
  );
  const buckets = [];

  if (period === "year") {
    let cursor = monthStart(today, 11);
    while (cursor <= today) {
      const month = cursor.slice(0, 7);
      const label = new Intl.DateTimeFormat("en-US", {
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${month}-01T00:00:00.000Z`));
      buckets.push({ date: month, label, count: 0 });
      cursor = monthStart(addCalendarDays(cursor, 32), 0);
    }

    for (const [date, count] of counts) {
      const bucket = buckets.find((item) => item.date === date.slice(0, 7));
      if (bucket) bucket.count += count;
    }
    return buckets;
  }

  for (let date = startDate; date <= today; date = addCalendarDays(date, 1)) {
    buckets.push({
      date,
      label: new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(dateFromString(date)),
      count: counts.get(date) || 0,
    });
  }
  return buckets;
};

const getReportOverview = async (req, res, next) => {
  try {
    const parsed = reportQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid report period.",
        errors: parsed.error.flatten(),
      });
    }

    const gymId = req.gym.id;
    const timeZone = getTimeZone(req.gym);
    const now = new Date();
    const today = getLocalDate(now, timeZone);
    const startDate = parsed.data.period === "week"
      ? addCalendarDays(today, -6)
      : parsed.data.period === "year"
        ? monthStart(today, 11)
        : addCalendarDays(today, -29);
    const startAt = localMidnightAsUtc(startDate, timeZone);
    const endAt = localMidnightAsUtc(addCalendarDays(today, 1), timeZone);
    const todayDate = dateFromString(today);
    const range = { gte: startAt, lt: endAt };

    const [
      activeMembers,
      activeMemberships,
      newMembers,
      eligibleMembersToday,
      attendanceToday,
      attendanceRows,
      capturedRevenue,
      paymentRows,
      enquiryRows,
    ] = await Promise.all([
      prisma.member.count({
        where: { gymId, status: "active" },
      }),
      prisma.membership.count({
        where: {
          gymId,
          status: "active",
          startDate: { lte: now },
          endDate: { gte: now },
        },
      }),
      prisma.member.count({
        where: { gymId, joiningDate: range },
      }),
      prisma.member.count({
        where: {
          gymId,
          status: "active",
          joiningDate: { lte: now },
        },
      }),
      prisma.attendance.count({
        where: {
          gymId,
          attendanceDate: todayDate,
          status: { in: ATTENDED_STATUSES },
          member: { is: { status: "active", joiningDate: { lte: now } } },
        },
      }),
      prisma.attendance.groupBy({
        by: ["attendanceDate"],
        where: {
          gymId,
          attendanceDate: { gte: dateFromString(startDate), lte: todayDate },
          status: { in: ATTENDED_STATUSES },
        },
        _count: { _all: true },
      }),
      prisma.payment.aggregate({
        where: {
          gymId,
          status: "captured",
          paidAt: range,
        },
        _sum: { amount: true },
      }),
      prisma.payment.groupBy({
        by: ["status"],
        where: { gymId, createdAt: range },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.enquiry.groupBy({
        by: ["status"],
        where: { gymId, createdAt: range },
        _count: { _all: true },
      }),
    ]);

    const attendanceByDay = makeTrend(
      parsed.data.period,
      startDate,
      today,
      attendanceRows
    );
    const paymentsByStatus = PAYMENT_STATUSES.map((status) => {
      const row = paymentRows.find((item) => item.status === status);
      return {
        status,
        count: row?._count._all || 0,
        amount: Number(row?._sum.amount || 0),
      };
    });
    const enquiriesByStatus = ENQUIRY_STATUSES.map((status) => {
      const row = enquiryRows.find((item) => item.status === status);
      return { status, count: row?._count._all || 0 };
    });
    const totalEnquiries = enquiriesByStatus.reduce((sum, item) => sum + item.count, 0);
    const convertedEnquiries =
      enquiriesByStatus.find((item) => item.status === "converted")?.count || 0;
    return res.status(200).json({
      success: true,
      period: parsed.data.period,
      fromDate: startDate,
      toDate: today,
      summary: {
        activeMembers,
        activeMemberships,
        newMembers,
        capturedRevenue: Number(capturedRevenue._sum.amount || 0),
        attendanceToday,
        attendanceRateToday: eligibleMembersToday
          ? Math.round((attendanceToday / eligibleMembersToday) * 100)
          : 0,
        totalEnquiries,
        convertedEnquiries,
        enquiryConversionRate: totalEnquiries
          ? Math.round((convertedEnquiries / totalEnquiries) * 100)
          : 0,
      },
      attendanceTrend: attendanceByDay,
      paymentsByStatus,
      enquiriesByStatus,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getReportOverview };