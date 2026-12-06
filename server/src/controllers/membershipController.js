
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");

const {
  createMembershipSchema,
  renewMembershipSchema,
  cancelMembershipSchema,
  parseMembershipListQuery,
} = require("../validators/membershipValidator");

const idPattern = /^[0-9a-f]{24}$/i;

const invalid = (res, errors) =>
  res.status(400).json({
    success: false,
    message: "Invalid membership details.",
    errors,
  });

const notFound = (res) =>
  res.status(404).json({
    success: false,
    message: "Membership not found.",
  });

const serialize = (membership) => ({
  ...membership,
  _id: membership.id,
  price: Number(membership.price),
});

const addDuration = (startDate, value, unit) => {
  const endDate = new Date(startDate);

  if (unit === "days") {
    endDate.setUTCDate(endDate.getUTCDate() + value);
  } else {
    const originalDay = endDate.getUTCDate();
    endDate.setUTCDate(1);
    endDate.setUTCMonth(endDate.getUTCMonth() + value);

    const lastDay = new Date(
      Date.UTC(
        endDate.getUTCFullYear(),
        endDate.getUTCMonth() + 1,
        0
      )
    ).getUTCDate();

    endDate.setUTCDate(Math.min(originalDay, lastDay));
  }

  // End date is inclusive.
  endDate.setUTCMilliseconds(endDate.getUTCMilliseconds() - 1);

  return endDate;
};

const expireMemberships = async (gymId) => {
  await prisma.membership.updateMany({
    where: {
      gymId,
      status: "active",
      endDate: { lt: new Date() },
    },
    data: { status: "expired" },
  });
};

const findOverlappingMembership = async (
  transaction,
  gymId,
  memberId,
  startDate,
  endDate
) => {
  return transaction.membership.findFirst({
    where: {
      gymId,
      memberId,
      status: "active",
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
    select: { id: true, startDate: true, endDate: true },
  });
};

// CREATE MEMBERSHIP
const createMembership = async (req, res, next) => {
  try {
    const parsed = createMembershipSchema.safeParse(req.body);

    if (!parsed.success) {
      return invalid(res, parsed.error.flatten());
    }

    const gymId = req.gym.id;
    const { memberId, planId, notes } = parsed.data;
    const startDate = parsed.data.startDate || new Date();

    const result = await prisma.$transaction(async (transaction) => {
      const member = await transaction.member.findFirst({
        where: {
          id: memberId,
          gymId,
          status: "active",
          user: { is: { gymId, role: "GYM_MEMBER", status: "active" } },
        },
        select: { id: true },
      });

      if (!member) {
        return { error: "MEMBER_NOT_FOUND" };
      }

      const plan = await transaction.membershipPlan.findFirst({
        where: {
          id: planId,
          gymId,
          status: "active",
        },
      });

      if (!plan) {
        return { error: "PLAN_NOT_FOUND" };
      }

      const endDate = addDuration(
        startDate,
        plan.durationValue,
        plan.durationUnit
      );

      const overlap = await findOverlappingMembership(
        transaction,
        gymId,
        memberId,
        startDate,
        endDate
      );

      if (overlap) {
        return { error: "OVERLAPPING_MEMBERSHIP" };
      }

      const membership = await transaction.membership.create({
        data: {
          id: generateObjectId(),
          gymId,
          memberId,
          planId,
          startDate,
          endDate,
          price: plan.price,
          notes: notes || "",
          status: "active",
        },
        include: {
          member: {
            include: {
              user: {
                select: { id: true, name: true, email: true, phone: true },
              },
            },
          },
          plan: true,
        },
      });

      return { membership };
    });

    if (result.error === "MEMBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Active member not found.",
      });
    }

    if (result.error === "PLAN_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Active membership plan not found.",
      });
    }

    if (result.error === "OVERLAPPING_MEMBERSHIP") {
      return res.status(409).json({
        success: false,
        message: "Member already has an overlapping active membership.",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Membership assigned successfully.",
      membership: serialize(result.membership),
    });
  } catch (error) {
    return next(error);
  }
};

// LIST MEMBERSHIPS
const listMemberships = async (req, res, next) => {
  try {
    const parsed = parseMembershipListQuery(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination or filter values.",
      });
    }

    const { page, limit, search, status } = parsed.data;
    const gymId = req.gym.id;

    await expireMemberships(gymId);

    const where = { gymId };

    if (status !== "all") {
      where.status = status;
    }

    if (search) {
      where.member = {
        is: {
          gymId,
          OR: [
            { memberCode: { contains: search, mode: "insensitive" } },
            {
              user: {
                is: {
                  OR: [
                    { name: { contains: search, mode: "insensitive" } },
                    { email: { contains: search, mode: "insensitive" } },
                    { phone: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
          ],
        },
      };
    }

    const [memberships, total] = await Promise.all([
      prisma.membership.findMany({
        where,
        include: {
          member: {
            include: {
              user: {
                select: { id: true, name: true, email: true, phone: true },
              },
            },
          },
          plan: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.membership.count({ where }),
    ]);

    return res.json({
      success: true,
      memberships: memberships.map(serialize),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      limit,
    });
  } catch (error) {
    return next(error);
  }
};

// GET SINGLE MEMBERSHIP
const getMembership = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return notFound(res);

    const gymId = req.gym.id;

    const membership = await prisma.membership.findFirst({
      where: {
        id: req.params.id,
        gymId,
      },
      include: {
        member: {
          include: {
            user: {
              select: { id: true, name: true, email: true, phone: true },
            },
          },
        },
        plan: true,
      },
    });

    if (!membership) return notFound(res);

    if (
      membership.status === "active" &&
      membership.endDate < new Date()
    ) {
      await prisma.membership.updateMany({
        where: { id: membership.id, gymId, status: "active" },
        data: { status: "expired" },
      });

      membership.status = "expired";
    }

    return res.json({
      success: true,
      membership: serialize(membership),
    });
  } catch (error) {
    return next(error);
  }
};

// GET MEMBER MEMBERSHIP HISTORY
const getMemberMemberships = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.memberId)) return notFound(res);

    const gymId = req.gym.id;
    const memberId = req.params.memberId;

    const member = await prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true },
    });

    if (!member) return notFound(res);

    await expireMemberships(gymId);

    const memberships = await prisma.membership.findMany({
      where: { gymId, memberId },
      include: { plan: true },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    });

    return res.json({
      success: true,
      memberships: memberships.map(serialize),
    });
  } catch (error) {
    return next(error);
  }
};

// RENEW MEMBERSHIP
const renewMembership = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return notFound(res);

    const parsed = renewMembershipSchema.safeParse(req.body);

    if (!parsed.success) {
      return invalid(res, parsed.error.flatten());
    }

    const gymId = req.gym.id;
    const currentId = req.params.id;

    const result = await prisma.$transaction(async (transaction) => {
      const current = await transaction.membership.findFirst({
        where: { id: currentId, gymId },
        include: { plan: true },
      });

      if (!current) return { error: "NOT_FOUND" };

      if (current.status === "cancelled") {
        return { error: "CANCELLED" };
      }

      const member = await transaction.member.findFirst({
        where: {
          id: current.memberId,
          gymId,
          status: "active",
          user: { is: { status: "active", role: "GYM_MEMBER" } },
        },
        select: { id: true },
      });

      if (!member) return { error: "MEMBER_INACTIVE" };

      const plan = parsed.data.planId
        ? await transaction.membershipPlan.findFirst({
            where: {
              id: parsed.data.planId,
              gymId,
              status: "active",
            },
          })
        : current.plan.status === "active"
          ? current.plan
          : null;

      if (!plan) return { error: "PLAN_NOT_FOUND" };

      const now = new Date();
      const requestedStart = parsed.data.startDate || now;

      // Continue after an existing unexpired membership.
      const startDate =
        current.status === "active" && current.endDate >= requestedStart
          ? new Date(current.endDate.getTime() + 1)
          : requestedStart;

      const endDate = addDuration(
        startDate,
        plan.durationValue,
        plan.durationUnit
      );

      const overlap = await findOverlappingMembership(
        transaction,
        gymId,
        current.memberId,
        startDate,
        endDate
      );

      if (overlap) return { error: "OVERLAPPING_MEMBERSHIP" };

      const membership = await transaction.membership.create({
        data: {
          id: generateObjectId(),
          gymId,
          memberId: current.memberId,
          planId: plan.id,
          startDate,
          endDate,
          price: plan.price,
          notes: parsed.data.notes || "",
          status: "active",
        },
        include: {
          member: {
            include: {
              user: {
                select: { id: true, name: true, email: true, phone: true },
              },
            },
          },
          plan: true,
        },
      });

      return { membership };
    });

    if (result.error === "NOT_FOUND") return notFound(res);

    if (result.error === "CANCELLED") {
      return res.status(409).json({
        success: false,
        message: "A cancelled membership cannot be renewed.",
      });
    }

    if (result.error === "MEMBER_INACTIVE") {
      return res.status(409).json({
        success: false,
        message: "Inactive members cannot receive a renewal.",
      });
    }

    if (result.error === "PLAN_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "An active membership plan is required.",
      });
    }

    if (result.error === "OVERLAPPING_MEMBERSHIP") {
      return res.status(409).json({
        success: false,
        message: "Another active membership overlaps this period.",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Membership renewed successfully.",
      membership: serialize(result.membership),
    });
  } catch (error) {
    return next(error);
  }
};

// CANCEL MEMBERSHIP
const cancelMembership = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return notFound(res);

    const parsed = cancelMembershipSchema.safeParse(req.body || {});

    if (!parsed.success) {
      return invalid(res, parsed.error.flatten());
    }

    const result = await prisma.membership.updateMany({
      where: {
        id: req.params.id,
        gymId: req.gym.id,
        status: "active",
      },
      data: {
        status: "cancelled",
        ...(parsed.data.notes !== undefined
          ? { notes: parsed.data.notes }
          : {}),
      },
    });

    if (!result.count) {
      const existing = await prisma.membership.findFirst({
        where: { id: req.params.id, gymId: req.gym.id },
        select: { id: true, status: true },
      });

      if (!existing) return notFound(res);

      return res.status(409).json({
        success: false,
        message: `Membership cannot be cancelled because its status is ${existing.status}.`,
      });
    }

    return res.json({
      success: true,
      message: "Membership cancelled successfully.",
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createMembership,
  listMemberships,
  getMembership,
  getMemberMemberships,
  renewMembership,
  cancelMembership,
};
