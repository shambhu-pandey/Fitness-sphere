const { z } = require("zod");

const planTypes = ["monthly", "quarterly", "half_yearly", "yearly", "custom"];
const durationUnits = ["days", "months"];
const statuses = ["active", "inactive"];

const baseShape = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).default(""),
  type: z.enum(planTypes),
  durationValue: z.number().int().min(1).max(1200),
  durationUnit: z.enum(durationUnits),
  price: z.number().finite().min(0).max(99999999.99),
  benefits: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
};

const standardDurations = {
  monthly: [1, "months"],
  quarterly: [3, "months"],
  half_yearly: [6, "months"],
  yearly: [12, "months"],
};

const validateStandardDuration = (value, ctx) => {
  const expected = standardDurations[value.type];
  if (expected && (value.durationValue !== expected[0] || value.durationUnit !== expected[1])) {
    ctx.addIssue({ code: "custom", path: ["durationValue"], message: "Duration must match the selected plan type." });
  }
};

const createMembershipPlanSchema = z.object(baseShape).superRefine(validateStandardDuration);
const updateMembershipPlanSchema = z.object({
  ...baseShape,
  status: z.enum(statuses),
}).partial().superRefine((value, ctx) => {
  if (value.type && value.durationValue && value.durationUnit) validateStandardDuration(value, ctx);
});

const parseListQuery = (query) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 10);
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const status = query.status || "all";
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100 || search.length > 100 || !["all", ...statuses].includes(status)) {
    return { success: false };
  }
  return { success: true, data: { page, limit, search, status } };
};

module.exports = { createMembershipPlanSchema, updateMembershipPlanSchema, parseListQuery };
