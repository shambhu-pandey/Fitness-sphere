const { z } = require("zod");

const objectId = z.string().regex(/^[0-9a-f]{24}$/i, "Invalid ID.");
const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(200) }).strict();
const profileSchema = z.object({
  phone: z.string().trim().max(32).optional(),
  address: z.object({
    street: z.string().trim().max(160).optional(), city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(), postalCode: z.string().trim().max(20).optional(), country: z.string().trim().max(80).optional(),
  }).strict().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, "Provide at least one profile field.");
const passwordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(12).max(200) }).strict();
const requestSchema = z.object({
  requestType: z.enum(["purchase", "renewal", "upgrade"]), requestedPlanId: objectId,
  currentMembershipId: objectId.optional(), message: z.string().trim().max(1000).default(""),
}).strict().superRefine((data, ctx) => {
  if (data.requestType === "purchase" && data.currentMembershipId) ctx.addIssue({ code: "custom", path: ["currentMembershipId"], message: "A new purchase cannot reference an existing membership." });
  if (data.requestType !== "purchase" && !data.currentMembershipId) ctx.addIssue({ code: "custom", path: ["currentMembershipId"], message: "Select the membership for this request." });
});
const reviewSchema = z.object({ status: z.enum(["approved", "rejected"]), reviewerNote: z.string().trim().max(1000).default("") }).strict();
const announcementSchema = z.object({ title: z.string().trim().min(3).max(150), body: z.string().trim().min(3).max(10000) }).strict();
const attendanceQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(10),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

module.exports = { announcementSchema, attendanceQuerySchema, loginSchema, objectId, passwordSchema, profileSchema, requestSchema, reviewSchema };
