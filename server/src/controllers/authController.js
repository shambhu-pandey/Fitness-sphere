
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { hasGymAccess } = require("../utils/saasSubscriptionAccess");

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 24 * 60 * 60 * 1000,
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured.");
    }

    // Find user only inside the resolved gym
    const user = await prisma.user.findUnique({
      where: {
        gymId_email: {
          gymId: req.gym.id,
          email: email.trim().toLowerCase(),
        },
      },
      select: {
        id: true,
        gymId: true,
        name: true,
        email: true,
        passwordHash: true,
        role: true,
        permissions: true,
        status: true,
      },
    });

    if (!user || user.status !== "active" || user.role === "GYM_MEMBER") {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    if (!hasGymAccess(req.gym) && user.role !== "GYM_OWNER") {
      return res.status(403).json({
        success: false,
        code: "SAAS_SUBSCRIPTION_REQUIRED",
        message: "Your gym's software subscription is inactive. Contact the gym owner.",
      });
    }

    const token = jwt.sign(
      {
        userId: user.id,
        gymId: user.gymId,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    await prisma.user.update({
      where: {
        gymId_id: {
          gymId: req.gym.id,
          id: user.id,
        },
      },
      data: { lastLoginAt: new Date() },
    });

    res.cookie("accessToken", token, cookieOptions);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        permissions: user.permissions || [],
        gymId: user.gymId,
      },
    });
  } catch (error) {
    next(error);
  }
};

const logout = (req, res) => {
  res.clearCookie("accessToken", cookieOptions);

  return res.status(200).json({
    success: true,
    message: "Logged out successfully.",
  });
};

const getMe = (req, res) => {
  return res.status(200).json({
    success: true,
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      permissions: req.user.permissions || [],
      gymId: req.user.gymId,
    },
  });
};

module.exports = { login, logout, getMe };
