
const mongoose = require("mongoose");
const User = require("../models/User");
const Member = require("../models/Member");
const { createMemberSchema, updateMemberSchema } = require("../validators/memberValidator");

const generateMemberCode = () => {
  return `BMW-${Date.now().toString().slice(-8)}`;
};


const createMember = async (req, res, next) => {
  const session = await mongoose.startSession();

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

    const normalizedEmail = email.toLowerCase();

    const existingUser = await User.findOne({
      gymId: req.gym._id,
      email: normalizedEmail,
    }).session(session);

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This email is already registered in your gym.",
      });
    }

    const passwordHash = await User.hashPassword(password);

    let createdMember;

    await session.withTransaction(async () => {
      const [createdUser] = await User.create(
        [
          {
            gymId: req.gym._id,
            name,
            email: normalizedEmail,
            phone,
            passwordHash,
            role: "GYM_MEMBER",
            permissions: [],
            status: "active",
          },
        ],
        { session }
      );

      const [member] = await Member.create(
        [
          {
            gymId: req.gym._id,
            userId: createdUser._id,
            memberCode: generateMemberCode(),
            dateOfBirth,
            gender,
            address,
            emergencyContact,
            notes,
            status: "active",
          },
        ],
        { session }
      );

      createdMember = {
        id: member._id,
        memberCode: member.memberCode,
        name: createdUser.name,
        email: createdUser.email,
        phone: createdUser.phone,
        status: member.status,
        joiningDate: member.joiningDate,
      };
    });

    return res.status(201).json({
      success: true,
      message: "Member created successfully.",
      member: createdMember,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A member with these details already exists.",
      });
    }

    next(error);
  } finally {
    await session.endSession();
  }
};



const getMembers = async (req, res, next) => {
  try {
    const totalStart = process.hrtime.bigint();

    const getTime = (start) =>
      Number(process.hrtime.bigint() - start) / 1e6;

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10)
    );

    const filter = { gymId: req.gym._id };

    if (["active", "inactive", "blocked"].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const search = String(req.query.search || "").trim();

    // 1. Measure search query
    if (search) {
      const searchStart = process.hrtime.bigint();

      const users = await User.find({
        gymId: req.gym._id,
        role: "GYM_MEMBER",
        $or: [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
          { phone: { $regex: search, $options: "i" } },
        ],
      }).select("_id");

      filter.userId = { $in: users.map((user) => user._id) };

      console.log(`[DB] Member search: ${getTime(searchStart).toFixed(2)} ms`);
    }

    // 2. Measure member fetch + populate
    const memberStart = process.hrtime.bigint();

    const membersPromise = Member.find(filter)
      .populate({
        path: "userId",
        match: { gymId: req.gym._id, role: "GYM_MEMBER" },
        select: "name email phone status",
      })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    // 3. Measure total count
    const countStart = process.hrtime.bigint();

    const countPromise = Member.countDocuments(filter);

    const [members, total] = await Promise.all([
      membersPromise,
      countPromise,
    ]);

    console.log(`[DB] Member fetch + populate: ${getTime(memberStart).toFixed(2)} ms`);
    console.log(`[DB] Member count: ${getTime(countStart).toFixed(2)} ms`);
    console.log(`[DB] Total getMembers: ${getTime(totalStart).toFixed(2)} ms`);

    return res.status(200).json({
      success: true,
      count: members.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      members: members.filter((member) => member.userId),
    });
  } catch (error) {
    next(error);
  }
};


// GET SINGLE MEMBER
const getMemberById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid member ID.",
      });
    }

    const member = await Member.findOne({
      _id: req.params.id,
      gymId: req.gym._id,
    }).populate({
      path: "userId",
      match: { gymId: req.gym._id, role: "GYM_MEMBER" },
      select: "name email phone status",
    });

    if (!member || !member.userId) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    return res.status(200).json({
      success: true,
      member,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE MEMBER
const updateMember = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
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

    const member = await Member.findOne({
      _id: req.params.id,
      gymId: req.gym._id,
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    const { name, email, phone, ...profileUpdates } = validation.data;

    if (email || name || phone) {
      const userUpdates = {};

      if (name !== undefined) userUpdates.name = name;
      if (phone !== undefined) userUpdates.phone = phone;

      if (email !== undefined) {
        const normalizedEmail = email.toLowerCase();

        const duplicate = await User.findOne({
          gymId: req.gym._id,
          email: normalizedEmail,
          _id: { $ne: member.userId },
        });

        if (duplicate) {
          return res.status(409).json({
            success: false,
            message: "This email is already registered in your gym.",
          });
        }

        userUpdates.email = normalizedEmail;
      }

      const updatedUser = await User.findOneAndUpdate(
        {
          _id: member.userId,
          gymId: req.gym._id,
          role: "GYM_MEMBER",
        },
        { $set: userUpdates },
        { new: true, runValidators: true }
      );

      if (!updatedUser) {
        return res.status(404).json({
          success: false,
          message: "Member login account not found.",
        });
      }
    }

    Object.assign(member, profileUpdates);
    await member.save();

    const updatedMember = await Member.findById(member._id).populate({
      path: "userId",
      select: "name email phone status",
    });

    return res.status(200).json({
      success: true,
      message: "Member updated successfully.",
      member: updatedMember,
    });
  } catch (error) {
    next(error);
  }
};

// SOFT DELETE / DEACTIVATE MEMBER
const deactivateMember = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid member ID.",
      });
    }

    const member = await Member.findOne({
      _id: req.params.id,
      gymId: req.gym._id,
    });

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Member not found.",
      });
    }

    member.status = "inactive";
    await member.save();

    await User.updateOne(
      {
        _id: member.userId,
        gymId: req.gym._id,
        role: "GYM_MEMBER",
      },
      { $set: { status: "inactive" } }
    );

    return res.status(200).json({
      success: true,
      message: "Member deactivated successfully.",
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createMember,
  getMembers,
  getMemberById,
  updateMember,
  deactivateMember,
};
