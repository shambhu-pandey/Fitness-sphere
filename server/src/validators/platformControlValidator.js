const { z } = require("zod");

const id = z.string().regex(/^[a-f0-9]{24}$/i);
const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const gymListQuery = z.object({
  ...pagination,
  search: z.string().trim().max(120).optional(),
  status: z.enum(["all", "active", "inactive", "suspended"]).default("all"),
  subscription: z.enum(["all", "trial", "paid", "expired", "past_due", "cancelled"]).default("all"),
}).strict();

const gymStatusBody = z.object({ action: z.enum(["activate", "suspend", "reactivate"]) }).strict();
const planBody = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  monthlyPrice: z.coerce.number().finite().min(0).max(10000000),
  yearlyPrice: z.coerce.number().finite().min(0).max(100000000),
  currency: z.string().trim().toUpperCase().length(3).default("INR"),
  memberLimit: z.union([z.coerce.number().int().min(1), z.null()]).default(null),
  staffLimit: z.union([z.coerce.number().int().min(1), z.null()]).default(null),
  features: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();

const planUpdateBody = planBody.partial().strict().refine((value) => Object.keys(value).length > 0, { message: "Provide at least one plan field." });
const planParams = z.object({ id });
const subscriptionQuery = z.object({
  ...pagination,
  search: z.string().trim().max(120).optional(),
  status: z.enum(["all", "trialing", "active", "past_due", "suspended", "cancelled"]).default("all"),
}).strict();
const subscriptionParams = z.object({ id });
const subscriptionChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("change_plan"), planId: id }).strict(),
  z.object({ action: z.literal("extend_trial"), days: z.coerce.number().int().min(1).max(90) }).strict(),
]);
const auditQuery = z.object({ ...pagination, entityType: z.string().trim().max(40).optional(), action: z.string().trim().max(60).optional() }).strict();
const domainQuery = z.object({ ...pagination, status: z.enum(["all", "reserved", "pending_verification", "active", "failed"]).default("all"), search: z.string().trim().max(120).optional() }).strict();

module.exports = { auditQuery, domainQuery, gymListQuery, gymStatusBody, planBody, planParams, planUpdateBody, subscriptionChange, subscriptionParams, subscriptionQuery };
