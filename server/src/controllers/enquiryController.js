const { prisma } = require("../config/prisma");
const { notifyGymTeam } = require("../services/communicationService");
const generateObjectId = require("../utils/generateObjectId");
const {
  createEnquirySchema,
  createPublicEnquirySchema,
  enquiryIdParamsSchema,
  listEnquiriesQuerySchema,
  updateEnquirySchema,
} = require("../validators/enquiryValidator");

const invalidRequest = (res, error, message) =>
  res.status(400).json({
    success: false,
    message,
    errors: error.flatten(),
  });

const getAssignee = async (gymId, assignedTo) => {
  if (!assignedTo) return null;

  return prisma.user.findFirst({
    where: {
      id: assignedTo,
      gymId,
      role: { in: ["GYM_OWNER", "GYM_STAFF"] },
      status: "active",
    },
    select: { id: true },
  });
};

const listEnquiries = async (req, res, next) => {
  try {
    const parsed = listEnquiriesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return invalidRequest(res, parsed.error, "Invalid enquiry filters.");
    }

    const { page, limit, search, status } = parsed.data;
    const gymId = req.gym.id;
    const where = {
      gymId,
      ...(status !== "all" ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search } },
              { email: { contains: search, mode: "insensitive" } },
              { source: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [enquiries, total, statusRows] = await Promise.all([
      prisma.enquiry.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          assignee: { select: { id: true, name: true } },
        },
      }),
      prisma.enquiry.count({ where }),
      prisma.enquiry.groupBy({
        by: ["status"],
        where: { gymId },
        _count: { _all: true },
      }),
    ]);
    const summary = Object.fromEntries(
      ["new", "contacted", "converted", "lost"].map((item) => [
        item,
        statusRows.find((row) => row.status === item)?._count._all || 0,
      ])
    );

    return res.status(200).json({
      success: true,
      enquiries,
      summary: {
        total: Object.values(summary).reduce((sum, count) => sum + count, 0),
        ...summary,
      },
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      limit,
    });
  } catch (error) {
    return next(error);
  }
};

const listEnquiryAssignees = async (req, res, next) => {
  try {
    const assignees = await prisma.user.findMany({
      where: {
        gymId: req.gym.id,
        role: { in: ["GYM_OWNER", "GYM_STAFF"] },
        status: "active",
      },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });

    return res.status(200).json({ success: true, assignees });
  } catch (error) {
    return next(error);
  }
};

const createEnquiry = async (req, res, next) => {
  try {
    const parsed = createEnquirySchema.safeParse(req.body);
    if (!parsed.success) {
      return invalidRequest(res, parsed.error, "Invalid enquiry details.");
    }

    const gymId = req.gym.id;
    const data = parsed.data;
    if (data.assignedTo && !(await getAssignee(gymId, data.assignedTo))) {
      return res.status(400).json({
        success: false,
        message: "Choose an active owner or staff member from this gym.",
      });
    }

    const enquiry = await prisma.enquiry.create({
      data: {
        id: generateObjectId(),
        gymId,
        name: data.name,
        phone: data.phone,
        email: data.email || null,
        message: data.message || "",
        source: data.source,
        assignedTo: data.assignedTo || null,
      },
      include: {
        assignee: { select: { id: true, name: true } },
      },
    });

    await notifyGymTeam({
      gymId, category: "enquiry", title: "New gym enquiry", preview: "A new enquiry is ready for review.",
      href: "/admin/enquiries", dedupeKey: `gym-enquiry:${enquiry.id}`, templateKey: "enquiry.created",
      subject: "A new enquiry was received", heading: "New gym enquiry",
      paragraphs: ["A new enquiry has been submitted to your gym.", "Sign in to Fitness Sphere to review and respond."],
    }).catch((error) => console.error(`[COMMUNICATION] Enquiry notice was not queued (${error.code || "QUEUE_FAILED"}).`));

    return res.status(201).json({
      success: true,
      message: "Enquiry created successfully.",
      enquiry,
    });
  } catch (error) {
    return next(error);
  }
};

const createPublicEnquiry = async (req, res, next) => {
  try {
    const parsed = createPublicEnquirySchema.safeParse(req.body);
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid enquiry details.");
    const data = parsed.data;
    const gymId = req.gym.id;
    if (data.interestedPlanId) {
      const plan = await prisma.membershipPlan.findFirst({ where: { id: data.interestedPlanId, gymId, status: "active", isPublic: true }, select: { id: true } });
      if (!plan) return res.status(400).json({ success: false, message: "Choose an available membership plan." });
    }
    const enquiry = await prisma.enquiry.create({ data: { id: generateObjectId(), gymId, name: data.name, phone: data.phone, email: data.email || null, message: data.message || "", source: "website", interestedPlanId: data.interestedPlanId || null }, select: { id: true } });
    await notifyGymTeam({
      gymId, category: "enquiry", title: "New gym enquiry", preview: "A new enquiry is ready for review.",
      href: "/admin/enquiries", dedupeKey: `gym-enquiry:${enquiry.id}`, templateKey: "enquiry.created",
      subject: "A new enquiry was received", heading: "New gym enquiry",
      paragraphs: ["A new enquiry has been submitted to your gym website.", "Sign in to Fitness Sphere to review and respond."],
    }).catch((error) => console.error(`[COMMUNICATION] Enquiry notice was not queued (${error.code || "QUEUE_FAILED"}).`));
    return res.status(201).json({ success: true, message: "Thanks, your enquiry has been sent." });
  } catch (error) { return next(error); }
};

const updateEnquiry = async (req, res, next) => {
  try {
    const params = enquiryIdParamsSchema.safeParse(req.params);
    const parsed = updateEnquirySchema.safeParse(req.body);
    if (!params.success) {
      return invalidRequest(res, params.error, "Invalid enquiry ID.");
    }
    if (!parsed.success) {
      return invalidRequest(res, parsed.error, "Invalid enquiry update.");
    }

    const gymId = req.gym.id;
    const data = { ...parsed.data };
    if (data.assignedTo && !(await getAssignee(gymId, data.assignedTo))) {
      return res.status(400).json({
        success: false,
        message: "Choose an active owner or staff member from this gym.",
      });
    }

    const result = await prisma.enquiry.updateMany({
      where: { id: params.data.id, gymId },
      data,
    });
    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Enquiry not found.",
      });
    }

    const enquiry = await prisma.enquiry.findFirst({
      where: { id: params.data.id, gymId },
      include: {
        assignee: { select: { id: true, name: true } },
      },
    });

    return res.status(200).json({
      success: true,
      message: "Enquiry updated successfully.",
      enquiry,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createEnquiry,
  createPublicEnquiry,
  listEnquiryAssignees,
  listEnquiries,
  updateEnquiry,
};
