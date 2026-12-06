
const { z } = require("zod");

const idSchema = z.string().regex(/^[0-9a-f]{24}$/i, "Invalid ID.");

const createMembershipSchema = z.object({
  memberId: idSchema,
  planId: idSchema,
  startDate: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
});

const renewMembershipSchema = z.object({
  planId: idSchema.optional(),
  startDate: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
});

const cancelMembershipSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
});

const parseMembershipListQuery = (query) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 10);
  const search =
    typeof query.search === "string" ? query.search.trim() : "";
  const status = query.status || "all";

  const allowedStatuses = [
    "all",
    "active",
    "expired",
    "cancelled",
  ];

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    search.length > 100 ||
    !allowedStatuses.includes(status)
  ) {
    return { success: false };
  }

  return {
    success: true,
    data: { page, limit, search, status },
  };
};

module.exports = {
  createMembershipSchema,
  renewMembershipSchema,
  cancelMembershipSchema,
  parseMembershipListQuery,
};
