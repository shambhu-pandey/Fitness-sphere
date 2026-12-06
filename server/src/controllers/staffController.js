
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const PERMISSIONS = require("../config/permissions");

const ALLOWED_PERMISSIONS = Object.values(PERMISSIONS);

const createStaff = async (req, res, next) => {
  try {
    const { name, email, password, permissions = [] } = req.body;

    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required.",
      });
    }

    if (password.length < 12) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 12 characters.",
      });
    }

    if (!Array.isArray(permissions)) {
      return res.status(400).json({
        success: false,
        message: "Permissions must be an array.",
      });
    }

    const invalidPermissions = permissions.filter(
      (permission) => !ALLOWED_PERMISSIONS.includes(permission)
    );

    if (invalidPermissions.length > 0) {
      return res.status(400).json({
        success: false,
        message: "One or more permissions are invalid.",
        invalidPermissions,
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: {
        gymId_email: {
          gymId: req.gym.id,
          email: normalizedEmail,
        },
      },
      select: {
        id: true,
      },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This email is already registered in your gym.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const staff = await prisma.user.create({
      data: {
        id: generateObjectId(),
        gymId: req.gym.id,
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: "GYM_STAFF",
        permissions,
        status: "active",
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        permissions: true,
      },
    });

    res.status(201).json({
      success: true,
      message: "Staff account created successfully.",
      staff: {
        id: staff.id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        permissions: staff.permissions,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "This email is already registered in your gym.",
      });
    }
    return next(error);
  }
};

const getStaff = async (req, res, next) => {
  try {
    const records = await prisma.user.findMany({
      where: {
        gymId: req.gym.id,
        role: "GYM_STAFF",
      },
      select: {
        id: true,
        name: true,
        email: true,
        permissions: true,
        status: true,
        createdAt: true,
      },
    });
    const staff = records.map((record) => ({ ...record, _id: record.id }));

    res.status(200).json({
      success: true,
      count: staff.length,
      staff,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createStaff, getStaff };
