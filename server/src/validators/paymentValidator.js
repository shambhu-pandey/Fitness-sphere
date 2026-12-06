const { z } = require("zod");

const idSchema = z.string().regex(/^[0-9a-f]{24}$/i, "Invalid ID.");

const createOrderSchema = z.object({
  memberId: idSchema,
  planId: idSchema,
  purpose: z.enum(["new", "renewal", "upgrade"]).default("new"),
  membershipId: idSchema.optional(),
  startDate: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
}).superRefine((data, ctx) => {
  if (["renewal", "upgrade"].includes(data.purpose) && !data.membershipId) {
    ctx.addIssue({
      code: "custom",
      path: ["membershipId"],
      message: "Membership ID is required for a renewal.",
    });
  }

  if (data.purpose === "new" && data.membershipId) {
    ctx.addIssue({
      code: "custom",
      path: ["membershipId"],
      message: "Membership ID is only valid for renewals.",
    });
  }
});

const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().min(1).max(256),
});

const offlinePaymentSchema = z.object({
  memberId: idSchema,
  planId: idSchema,
  method: z.enum(["cash", "upi"]),
  purpose: z.enum(["new", "renewal"]).default("new"),
  membershipId: idSchema.optional(),
  startDate: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
}).superRefine((data, ctx) => {
  if (data.purpose === "renewal" && !data.membershipId) {
    ctx.addIssue({ code: "custom", path: ["membershipId"], message: "Membership ID is required for a renewal." });
  }
  if (data.purpose === "new" && data.membershipId) {
    ctx.addIssue({ code: "custom", path: ["membershipId"], message: "Membership ID is only valid for renewals." });
  }
});

const refundPaymentSchema = z.object({
  amount: z.coerce.number().positive().finite().optional(),
  reason: z.string().trim().max(500).optional(),
}).strict();

const platformAccountStatusSchema = z.object({
  status: z.enum(["not_started", "pending", "active", "rejected", "restricted"]),
  razorpayAccountId: z.string().trim().min(4).max(100).optional().nullable(),
  rejectionReason: z.string().trim().max(500).optional().nullable(),
}).strict();

module.exports = {
  createOrderSchema,
  verifyPaymentSchema,
  offlinePaymentSchema,
  refundPaymentSchema,
  platformAccountStatusSchema,
};
