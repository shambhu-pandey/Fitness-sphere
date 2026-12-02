
const { z } = require("zod");

const createMemberSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(10).max(15),
  password: z.string().min(12).max(128),

  dateOfBirth: z.coerce.date().optional(),

  gender: z
    .enum(["male", "female", "other", "prefer_not_to_say"])
    .optional(),

  address: z
    .object({
      street: z.string().trim().max(150).optional(),
      city: z.string().trim().max(100).optional(),
      state: z.string().trim().max(100).optional(),
      postalCode: z.string().trim().max(10).optional(),
      country: z.string().trim().max(100).optional(),
    })
    .optional(),

  emergencyContact: z
    .object({
      name: z.string().trim().max(100).optional(),
      phone: z.string().trim().max(15).optional(),
      relationship: z.string().trim().max(50).optional(),
    })
    .optional(),

  notes: z.string().trim().max(1000).optional(),
});

const updateMemberSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().max(150).optional(),
  phone: z.string().trim().min(10).max(15).optional(),
  dateOfBirth: z.coerce.date().nullable().optional(),
  gender: z
    .enum(["male", "female", "other", "prefer_not_to_say"])
    .optional(),
  address: createMemberSchema.shape.address,
  emergencyContact: createMemberSchema.shape.emergencyContact,
  notes: z.string().trim().max(1000).optional(),
  status: z.enum(["active", "inactive", "blocked"]).optional(),
}).strict();

module.exports = {
  createMemberSchema,
  updateMemberSchema,
};
