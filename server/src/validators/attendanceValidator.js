const { z } = require("zod");

const idPattern = /^[0-9a-f]{24}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const isCalendarDate = (value) => {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const dateSchema = z.string().refine(isCalendarDate, "Expected a valid YYYY-MM-DD date.");
const idSchema = z.string().regex(idPattern, "Expected a valid member ID.");
const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(10);

const checkInSchema = z.object({
  memberId: idSchema,
  notes: z.string().trim().max(1000).optional(),
}).strict();

const attendanceIdParamsSchema = z.object({
  id: idSchema,
});

const memberIdParamsSchema = z.object({
  memberId: idSchema,
});

const todayQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  search: z.string().trim().max(100).optional(),
  status: z.enum(["present", "late"]).optional(),
  sort: z.enum(["asc", "desc"]).default("desc"),
});

const historyQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  fromDate: dateSchema.optional(),
  toDate: dateSchema.optional(),
  memberId: idSchema.optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(["present", "late"]).optional(),
});

const reportQuerySchema = z.object({
  period: z.enum(["daily", "weekly", "monthly"]).default("monthly"),
  fromDate: dateSchema.optional(),
  toDate: dateSchema.optional(),
  memberId: idSchema.optional(),
});

const memberSearchQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  search: z.string().trim().max(100).optional(),
});

const correctionSchema = z.object({
  attendanceDate: dateSchema.optional(),
  checkInAt: z.string().datetime({ offset: true }).optional(),
  checkOutAt: z.string().datetime({ offset: true }).nullable().optional(),
  status: z.enum(["present", "late"]).optional(),
  method: z.enum(["manual", "qr"]).optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one attendance field must be provided.",
});

module.exports = {
  attendanceIdParamsSchema,
  checkInSchema,
  correctionSchema,
  historyQuerySchema,
  memberIdParamsSchema,
  memberSearchQuerySchema,
  reportQuerySchema,
  todayQuerySchema,
};
