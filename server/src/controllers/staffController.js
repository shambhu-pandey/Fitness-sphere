
const User = require("../models/User");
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

    const existingUser = await User.findOne({
      gymId: req.gym._id,
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This email is already registered in your gym.",
      });
    }

    const passwordHash = await User.hashPassword(password);

    const staff = await User.create({
      gymId: req.gym._id,
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "GYM_STAFF",
      permissions,
      status: "active",
    });

    res.status(201).json({
      success: true,
      message: "Staff account created successfully.",
      staff: {
        id: staff._id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        permissions: staff.permissions,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getStaff = async (req, res, next) => {
  try {
    const staff = await User.find({
      gymId: req.gym._id,
      role: "GYM_STAFF",
    }).select("name email permissions status createdAt");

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
