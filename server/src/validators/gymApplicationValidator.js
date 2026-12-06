const { z } = require("zod");

const optionalText = (max) => z.string().trim().max(max).optional().default("");
const gymApplicationSchema = z.object({
  gymName: z.string().trim().min(2).max(120),
  legalName: optionalText(160),
  description: optionalText(2000),
  email: z.string().trim().email().max(150).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(30),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().email().max(150).transform((value) => value.toLowerCase()),
  ownerPhone: z.string().trim().min(7).max(30),
  address: z.object({
    street: optionalText(250),
    city: z.string().trim().min(1).max(100),
    state: z.string().trim().min(1).max(100),
    postalCode: optionalText(20),
    country: z.string().trim().min(1).max(80).default("India"),
  }).strict(),
  websiteDetails: z.object({
    facilities: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
    trainers: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
    openingHours: optionalText(500),
    socialLinks: z.record(z.string().max(300)).default({}),
    membershipPlans: z.array(z.object({
      name: z.string().trim().min(1).max(100),
      price: z.number().finite().nonnegative().max(10000000),
      duration: z.string().trim().max(80),
    }).strict()).max(30).default([]),
    brandColors: z.object({ primary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).default({}),
  }).default({}),
}).strict();

const applicationReviewSchema = z.object({
  status: z.enum(["under_review", "changes_requested", "approved", "rejected"]),
  internalNotes: z.string().trim().max(4000).optional(),
  reviewMessage: z.string().trim().max(2000).optional(),
}).strict();

const provisionApplicationSchema = z.object({
  planCode: z.string().trim().min(1).max(30).regex(/^[a-z0-9-]+$/).default("starter"),
}).strict();

// Platform administrators can register a gym directly when the business has
// already been approved off-platform. Keep the gym and owner fields identical
// to the public application schema so both flows feed the same provisioning
// service and validation rules.
const directGymOwnerSchema = gymApplicationSchema.extend({
  planCode: provisionApplicationSchema.shape.planCode,
});

const acceptInvitationSchema = z.object({
  token: z.string().min(40).max(100),
  password: z.string().min(10).max(128),
}).strict();

module.exports = { gymApplicationSchema, applicationReviewSchema, provisionApplicationSchema, directGymOwnerSchema, acceptInvitationSchema };
