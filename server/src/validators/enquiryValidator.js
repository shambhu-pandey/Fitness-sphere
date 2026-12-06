const { z } = require("zod");

const idSchema = z.string().regex(/^[0-9a-f]{24}$/i, "Expected a valid ID.");
const pageSchema = z.coerce.number().int().min(1).max(100000).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(10);
const emailSchema = z.string().trim().email().max(150).transform((value) => value.toLowerCase());

const listEnquiriesQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["all", "new", "contacted", "converted", "lost"]).default("all"),
}).strict();

const enquiryIdParamsSchema = z.object({
  id: idSchema,
});

const createEnquirySchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(7).max(20),
  email: emailSchema.nullable().optional(),
  message: z.string().trim().max(1000).optional(),
  source: z.string().trim().min(1).max(50).default("walk_in"),
  assignedTo: idSchema.nullable().optional(),
}).strict();

const createPublicEnquirySchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(7).max(20),
  email: emailSchema.nullable().optional(),
  message: z.string().trim().max(1000).optional(),
  interestedPlanId: idSchema.nullable().optional(),
}).strict();

const updateEnquirySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().min(7).max(20).optional(),
  email: emailSchema.nullable().optional(),
  message: z.string().trim().max(1000).optional(),
  source: z.string().trim().min(1).max(50).optional(),
  status: z.enum(["new", "contacted", "converted", "lost"]).optional(),
  assignedTo: idSchema.nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one enquiry field must be provided.",
});

module.exports = {
  createEnquirySchema,
  createPublicEnquirySchema,
  enquiryIdParamsSchema,
  listEnquiriesQuerySchema,
  updateEnquirySchema,
};
