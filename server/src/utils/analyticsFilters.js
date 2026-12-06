const { z } = require("zod");
const {
  addCalendarDays,
  countCalendarDays,
  getLocalDate,
  localMidnightAsUtc,
} = require("./gymDate");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const periodValues = ["today", "yesterday", "last7", "last30", "thisMonth", "lastMonth", "last3Months", "last6Months", "thisYear", "custom"];

const analyticsQuerySchema = z.object({
  period: z.enum(periodValues).default("last30"),
  fromDate: z.string().regex(DATE_PATTERN).optional(),
  toDate: z.string().regex(DATE_PATTERN).optional(),
  gymId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  planId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  status: z.enum(["trialing", "active", "past_due", "suspended", "cancelled"]).optional(),
  billingCycle: z.enum(["monthly", "yearly"]).optional(),
  method: z.enum(["upi", "card", "cash"]).optional(),
  paymentStatus: z.enum(["created", "authorized", "captured", "failed", "refunded", "partially_refunded"]).optional(),
  membershipStatus: z.enum(["active", "expired", "cancelled"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  format: z.enum(["json", "csv", "pdf"]).default("json"),
}).strict().superRefine((value, context) => {
  if ((value.period === "custom") !== Boolean(value.fromDate && value.toDate)) {
    context.addIssue({ code: "custom", path: ["fromDate"], message: "Custom ranges require both fromDate and toDate. Other periods do not accept custom dates." });
  }
  for (const field of ["fromDate", "toDate"]) {
    const date = value[field];
    if (date) {
      const parsedDate = new Date(`${date}T00:00:00.000Z`);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
        context.addIssue({ code: "custom", path: [field], message: "Enter a valid calendar date." });
      }
    }
  }
});

const shiftMonth = (date, offset) => {
  const result = new Date(`${date.slice(0, 7)}-01T00:00:00.000Z`);
  result.setUTCMonth(result.getUTCMonth() + offset);
  return result.toISOString().slice(0, 10);
};

const resolveAnalyticsRange = (query, timeZone = "Asia/Kolkata", now = new Date()) => {
  const today = getLocalDate(now, timeZone);
  let fromDate;
  let toDate = today;
  if (query.period === "custom") {
    fromDate = query.fromDate;
    toDate = query.toDate;
  } else if (query.period === "today") fromDate = today;
  else if (query.period === "yesterday") fromDate = toDate = addCalendarDays(today, -1);
  else if (query.period === "last7") fromDate = addCalendarDays(today, -6);
  else if (query.period === "last30") fromDate = addCalendarDays(today, -29);
  else if (query.period === "thisMonth") fromDate = `${today.slice(0, 7)}-01`;
  else if (query.period === "lastMonth") {
    fromDate = shiftMonth(today, -1);
    toDate = addCalendarDays(`${today.slice(0, 7)}-01`, -1);
  } else if (query.period === "last3Months") fromDate = shiftMonth(today, -2);
  else if (query.period === "last6Months") fromDate = shiftMonth(today, -5);
  else fromDate = `${today.slice(0, 4)}-01-01`;

  if (fromDate > toDate || countCalendarDays(fromDate, toDate) > 732) {
    return { error: "Date ranges must be ordered and no longer than two years." };
  }
  const startAt = localMidnightAsUtc(fromDate, timeZone);
  const endAt = localMidnightAsUtc(addCalendarDays(toDate, 1), timeZone);
  const dayCount = countCalendarDays(fromDate, toDate);
  const previousToDate = addCalendarDays(fromDate, -1);
  const previousFromDate = addCalendarDays(previousToDate, -(dayCount - 1));
  return {
    fromDate,
    toDate,
    startAt,
    endAt,
    previousStartAt: localMidnightAsUtc(previousFromDate, timeZone),
    previousEndAt: startAt,
    previousFromDate,
    previousToDate,
    timeZone,
    bucket: dayCount > 100 ? "month" : "day",
  };
};

const pagination = ({ page, limit }) => ({ skip: (page - 1) * limit, take: limit });

module.exports = { analyticsQuerySchema, pagination, resolveAnalyticsRange };
