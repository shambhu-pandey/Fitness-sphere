const { z } = require("zod");

const idSchema = z.string().regex(/^[0-9a-f]{24}$/i, "Expected a valid ID.");

const checkoutSchema = z.object({
  planId: idSchema,
  billingCycle: z.enum(["monthly", "yearly"]),
}).strict();

const verifyCheckoutSchema = z.object({
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/i),
}).strict();

module.exports = { checkoutSchema, verifyCheckoutSchema };
