const assert = require("node:assert/strict");
const test = require("node:test");
const { analyticsQuerySchema, resolveAnalyticsRange } = require("./analyticsFilters");

test("analytics presets resolve inclusive calendar dates in the requested timezone", () => {
  const now = new Date("2026-12-06T05:00:00.000Z");
  const today = resolveAnalyticsRange({ period: "today" }, "Asia/Kolkata", now);
  const yesterday = resolveAnalyticsRange({ period: "yesterday" }, "Asia/Kolkata", now);
  const lastMonth = resolveAnalyticsRange({ period: "lastMonth" }, "Asia/Kolkata", now);
  assert.equal(today.fromDate, "2026-12-06");
  assert.equal(today.toDate, "2026-12-06");
  assert.equal(yesterday.fromDate, "2026-12-05");
  assert.equal(lastMonth.fromDate, "2026-11-01");
  assert.equal(lastMonth.toDate, "2026-11-30");
  assert.equal(today.endAt.toISOString(), "2026-12-06T18:30:00.000Z");
});

test("custom analytics ranges require valid, ordered dates and cap the range at two years", () => {
  assert.equal(analyticsQuerySchema.safeParse({ period: "custom", fromDate: "2026-02-30", toDate: "2026-03-01" }).success, false);
  assert.equal(analyticsQuerySchema.safeParse({ period: "custom", fromDate: "2026-01-01" }).success, false);
  const reversed = resolveAnalyticsRange({ period: "custom", fromDate: "2026-03-02", toDate: "2026-03-01" });
  const tooLong = resolveAnalyticsRange({ period: "custom", fromDate: "2023-01-01", toDate: "2026-01-01" });
  assert.ok(reversed.error);
  assert.ok(tooLong.error);
});

test("analytics filters validate supported report and status options", () => {
  assert.equal(analyticsQuerySchema.safeParse({ period: "last7", paymentStatus: "captured" }).success, true);
  assert.equal(analyticsQuerySchema.safeParse({ period: "last7", paymentStatus: "unknown" }).success, false);
  assert.equal(analyticsQuerySchema.safeParse({ period: "day" }).success, false);
});
