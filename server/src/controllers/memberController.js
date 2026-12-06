const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { notifyMember } = require("../services/communicationService");
const { createDownloadUrl } = require("../services/fileStorage");
const { tenantPrefix } = require("../utils/storageKeys");
const generateObjectId = require("../utils/generateObjectId");
const { createMemberSchema, updateMemberSchema } = require("../validators/memberValidator");

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  status: true,
};

const ADDRESS_DEFAULTS = {
  street: "",
  city: "",
  state: "",
  postalCode: "",
  country: "India",
};

const EMERGENCY_CONTACT_DEFAULTS = {
  name: "",
  phone: "",
  relationship: "",
};

const generateMemberCode = () => `BMW-${Date.now().toString().slice(-8)}`;
const normalizeObjectId = (id) =>
  typeof id === "string" && /^[0-9a-f]{24}$/i.test(id) ? id.toLowerCase() : null;

const withDefaults = (value, defaults) => ({ ...defaults, ...value });

const serializeUser = (user) => {
  if (!user) return null;
  return {
    id: user.id,
    _id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    status: user.status,
  };
};

const serializeMember = (member) => {
  const { user, profileImageKey, profileImageUrl, ...data } = member;
  return {
    ...data,
    _id: member.id,
    userId: serializeUser(user),
    profileImageUrl: profileImageUrl || null,
  };
};

const getProfileImageUrl = async (gymId, key) => {
  if (typeof key !== "string" || !key.startsWith(tenantPrefix(gymId, "members"))) return null;
  const download = await createDownloadUrl(key);
  return download.url;
};

const sendDuplicateResponse = (res) =>
  res.status(409).json({
    success: false,
    message: "A member with these details already exists.",
  });

const createMember = async (req, res, next) => {
  try {
    const validation = createMemberSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid member details.",
        errors: validation.error.flatten(),
      });
    }

    const {
      name,
      email,
      phone,
      password,
      dateOfBirth,
      gender,
      address,
      emergencyContact,
      notes,
    } = validation.data;
    const gymId = req.gym.id;
    const normalizedEmail = email.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { gymId_email: { gymId, email: normalizedEmail } },
      select: { id: true },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This email is already registered in your gym.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const member = await prisma.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          id: generateObjectId(),
          gymId,
          name,
          email: normalizedEmail,
          phone,
          passwordHash,
          role: "GYM_MEMBER",
          permissions: [],
          status: "active",
        },
        select: { id: true },
      });

      const createdMember = await transaction.member.create({
        data: {
          id: generateObjectId(),
          gymId,
          userId: user.id,
          memberCode: generateMemberCode(),
          dateOfBirth: dateOfBirth || null,
          gender: gender || "prefer_not_to_say",
          address: withDefaults(address || {}, ADDRESS_DEFAULTS),
          emergencyContact: withDefaults(
            emergencyContact || {},
            EMERGENCY_CONTACT_DEFAULTS
          ),
          notes: notes || "",
          status: "active",
        },
        select: {
          id: true,
          memberCode: true,
          status: true,
          joiningDate: true,
        },
      });

      return {
        id: createdMember.id,
        memberCode: createdMember.memberCode,
        name,
        email: normalizedEmail,
        phone,
        status: createdMember.status,
        joiningDate: createdMember.joiningDate,
      };
    });

    await notifyMember({
      gymId, memberId: member.id, category: "system", title: "Welcome to your gym",
      preview: "Your member account is ready.", href: "/member",
      dedupeKey: `member-registration:${member.id}`, templateKey: "member.registration",
      subject: "Welcome to your gym", heading: "Your member account is ready",
      paragraphs: ["Your gym has created your Fitness Sphere member account.", "Sign in to view your membership and payment activity."],
    }).catch((error) => console.error(`[COMMUNICATION] Member welcome was not queued (${error.code || "QUEUE_FAILED"}).`));

    return res.status(201).json({
      success: true,
      message: "Member created successfully.",
      member,
    });
  } catch (error) {
    if (error.code === "P2002") {
      return sendDuplicateResponse(res);
    }
    return next(error);
  }
};

const getMembers = async (req, res, next) => {
  try {
    if (req.memberListPage) {
      const { members, total, page, limit } = req.memberListPage;
      return res.status(200).json({
        success: true,
        count: members.length,
        total,
        page,
        pages: Math.ceil(total / limit),
        members: members.map(serializeMember),
      });
    }

    const totalStart = process.hrtime.bigint();
    const getTime = (start) => Number(process.hrtime.bigint() - start) / 1e6;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const gymId = req.gym.id;
    const userWhere = {
      gymId,
      role: "GYM_MEMBER",
    };
    const where = {
      gymId,
      user: { is: userWhere },
    };

    if (["active", "inactive", "blocked"].includes(req.query.status)) {
      where.status = req.query.status;
    }

    const search = String(req.query.search || "").trim();
    if (search) {
      userWhere.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ];
    }

    const measureQuery = async (label, query) => {
      const start = process.hrtime.bigint();
      try {
        return await query();
      } finally {
        console.log(`[DB] ${label}: ${getTime(start).toFixed(2)} ms`);
      }
    };
    const membersPromise = measureQuery("Member fetch + populate", () =>
      prisma.member.findMany({
        where,
        include: { user: { select: USER_PUBLIC_SELECT } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      })
    );
    const countPromise = measureQuery("Member count", () =>
      prisma.member.count({ where })
    );
    const [members, total] = await Promise.all([membersPromise, countPromise]);

    console.log(`[DB] Total getMembers: ${getTime(totalStart).toFixed(2)} ms`);

    return res.status(200).json({
      success: true,
      count: members.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      members: members.map(serializeMember),
    });
  } catch (error) {
    return next(error);
  }
};

const getMemberById = async (req, res, next) => {
  try {
    const id = normalizeObjectId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid member ID.",
      });
    }

    const gymId = req.gym.id;
    const member = await prisma.member.findFirst({
      where: {
        id,
        gymId,
        user: { is: { gymId, role: "GYM_MEMBER" } },
      },
      include: { user: { select: USER_PUBLIC_SELECT } },
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    return res.status(200).json({
      success: true,
      member: serializeMember({
        ...member,
        profileImageUrl: await getProfileImageUrl(gymId, member.profileImageKey),
      }),
    });
  } catch (error) {
    return next(error);
  }
};

const updateMember = async (req, res, next) => {
  try {
    const id = normalizeObjectId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid member ID.",
      });
    }

    const validation = updateMemberSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid update details.",
        errors: validation.error.flatten(),
      });
    }

    const gymId = req.gym.id;
    const member = await prisma.member.findFirst({
      where: {
        id,
        gymId,
        user: { is: { gymId, role: "GYM_MEMBER" } },
      },
      select: { id: true, userId: true },
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    const { name, email, phone, ...profileUpdates } = validation.data;
    const userUpdates = {};
    if (name !== undefined) userUpdates.name = name;
    if (phone !== undefined) userUpdates.phone = phone;

    if (email !== undefined) {
      const normalizedEmail = email.toLowerCase();
      const duplicate = await prisma.user.findFirst({
        where: {
          gymId,
          role: "GYM_MEMBER",
          email: normalizedEmail,
          id: { not: member.userId },
        },
        select: { id: true },
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "This email is already registered in your gym.",
        });
      }
      userUpdates.email = normalizedEmail;
    }

    if (profileUpdates.address) {
      profileUpdates.address = withDefaults(profileUpdates.address, ADDRESS_DEFAULTS);
    }
    if (profileUpdates.emergencyContact) {
      profileUpdates.emergencyContact = withDefaults(
        profileUpdates.emergencyContact,
        EMERGENCY_CONTACT_DEFAULTS
      );
    }

    const updatedMember = await prisma.$transaction(async (transaction) => {
      if (Object.keys(userUpdates).length > 0) {
        const userUpdate = await transaction.user.updateMany({
          where: {
            id: member.userId,
            gymId,
            role: "GYM_MEMBER",
          },
          data: userUpdates,
        });
        if (userUpdate.count === 0) {
          throw Object.assign(new Error("Member login account not found."), {
            status: 404,
          });
        }
      }

      if (Object.keys(profileUpdates).length > 0) {
        const memberUpdate = await transaction.member.updateMany({
          where: { id, gymId },
          data: profileUpdates,
        });
        if (memberUpdate.count === 0) {
          throw Object.assign(new Error("Member not found."), { status: 404 });
        }
      }

      return transaction.member.findFirst({
        where: { id, gymId },
        include: { user: { select: USER_PUBLIC_SELECT } },
      });
    });

    return res.status(200).json({
      success: true,
      message: "Member updated successfully.",
      member: serializeMember({
        ...updatedMember,
        profileImageUrl: await getProfileImageUrl(gymId, updatedMember.profileImageKey),
      }),
    });
  } catch (error) {
    if (error.code === "P2002") {
      return sendDuplicateResponse(res);
    }
    return next(error);
  }
};

const deactivateMember = async (req, res, next) => {
  try {
    const id = normalizeObjectId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid member ID.",
      });
    }

    const gymId = req.gym.id;
    const member = await prisma.$transaction(async (transaction) => {
      const current = await transaction.member.findFirst({
        where: { id, gymId },
        select: { id: true, userId: true },
      });
      if (!current) return null;

      await transaction.member.updateMany({
        where: { id: current.id, gymId },
        data: { status: "inactive" },
      });
      await transaction.user.updateMany({
        where: {
          id: current.userId,
          gymId,
          role: "GYM_MEMBER",
        },
        data: { status: "inactive" },
      });

      return current;
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Member deactivated successfully.",
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createMember,
  getMembers,
  getMemberById,
  updateMember,
  deactivateMember,
};
