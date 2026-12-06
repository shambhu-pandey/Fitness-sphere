const { z } = require("zod");

const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const time = z.string().regex(/^(?:$|(?:[01]\d|2[0-3]):[0-5]\d)$/);
const dayHours = z.object({ open: time, close: time, closed: z.boolean() }).strict();
const hours = z.object(Object.fromEntries(days.map((day) => [day, dayHours.optional()]))).strict();
const addressSchema = z.object({
  street: z.string().trim().max(250).optional(),
  line1: z.string().trim().max(160).optional(),
  line2: z.string().trim().max(160).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().max(80).optional(),
  landmark: z.string().trim().max(160).optional(),
}).strict();

const profileSchema = z.object({
  gymName: z.string().trim().min(2).max(120).optional(),
  email: z.union([z.string().trim().email().max(150), z.literal("")]).optional(),
  phone: z.string().trim().max(30).optional(),
  whatsappNumber: z.string().trim().max(30).optional(),
  address: addressSchema.optional(),
  establishedYear: z.union([z.number().int().min(1800).max(new Date().getFullYear()), z.null()]).optional(),
  category: z.string().trim().max(80).optional(),
  mapLink: z.union([z.string().url().max(500).refine((value) => /^https:\/\//i.test(value)), z.literal("")]).optional(),
  openingHours: hours.optional(),
  closedDays: z.array(z.enum(days)).max(7).optional(),
  holidayClosure: z.string().trim().max(1000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, { message: "At least one profile field must be supplied." });

const settingsSchema = z.object({
  description: z.string().trim().max(2000).optional(),
  tagline: z.string().trim().max(180).optional(),
  headline: z.string().trim().max(180).optional(),
  heroDescription: z.string().trim().max(1000).optional(),
  aboutContent: z.string().trim().max(5000).optional(),
  ctaText: z.string().trim().max(60).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  themePreference: z.enum(["dark", "light"]).optional(),
  template: z.enum(["classic", "editorial", "performance"]).optional(),
  openingHours: z.string().trim().max(800).optional(),
  facilities: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  trainers: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  socialLinks: z.record(z.string().max(30), z.string().url().max(300).refine((value) => /^https:\/\//i.test(value))).optional(),
  mapLink: z.string().url().max(500).refine((value) => /^https:\/\//i.test(value)).optional(),
  whatsappNumber: z.string().trim().max(30).optional(),
  establishedYear: z.number().int().min(1800).max(new Date().getFullYear()).nullable().optional(),
  category: z.string().trim().max(80).optional(),
  holidayClosure: z.string().trim().max(1000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, { message: "At least one setting must be supplied." });

const recordId = z.string().trim().min(1).max(80).regex(/^[\w-]+$/);
const facilitiesSchema = z.array(z.object({
  id: recordId.optional(), name: z.string().trim().min(1).max(100), description: z.string().trim().max(1000).default(""),
  imageId: recordId.nullable().optional(), displayOrder: z.number().int().min(0).max(999).default(0), isActive: z.boolean().default(true),
}).strict()).max(50);
const trainersSchema = z.array(z.object({
  id: recordId.optional(), name: z.string().trim().min(1).max(120), specialization: z.string().trim().max(120).default(""),
  experience: z.string().trim().max(80).default(""), biography: z.string().trim().max(1000).default(""),
  contact: z.string().trim().max(150).default(""), showContact: z.boolean().default(false), imageId: recordId.nullable().optional(),
  displayOrder: z.number().int().min(0).max(999).default(0), isActive: z.boolean().default(true),
}).strict()).max(50);
const gallerySchema = z.array(z.object({ id: recordId, caption: z.string().trim().max(200).default(""), alt: z.string().trim().max(160).default(""), displayOrder: z.number().int().min(0).max(999).default(0), isActive: z.boolean().default(true) }).strict()).max(50);
const contentSchema = z.object({ facilities: facilitiesSchema.optional(), trainers: trainersSchema.optional(), gallery: gallerySchema.optional() })
  .strict().refine((value) => Object.keys(value).length > 0, { message: "Choose at least one content collection to update." });

module.exports = {
  updateWebsiteContentSchema: contentSchema,
  updateWebsiteProfileSchema: profileSchema,
  updateWebsiteSettingsSchema: settingsSchema,
};
