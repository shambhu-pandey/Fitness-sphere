const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { platformCookieOptions } = require("../middleware/platformAuthMiddleware");
const { platformLoginSchema } = require("../validators/platformAuthValidator");

const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 10);

const loginPlatformAdmin = async (req, res, next) => {
  try {
    const parsed = platformLoginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid email and password." });

    const admin = await prisma.platformAdmin.findUnique({ where: { email: parsed.data.email } });
    const passwordMatches = await bcrypt.compare(parsed.data.password, admin?.passwordHash || DUMMY_PASSWORD_HASH);
    if (!admin || !admin.isActive || !passwordMatches) {
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured.");

    const token = jwt.sign(
      { type: "platform_admin", platformAdminId: admin.id },
      process.env.JWT_SECRET,
      { expiresIn: "8h", issuer: "bmw-gym-platform" }
    );
    await prisma.platformAdmin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    res.cookie("platformAccessToken", token, platformCookieOptions);
    return res.json({ success: true, admin: { id: admin.id, name: admin.name, email: admin.email } });
  } catch (error) { return next(error); }
};

const getPlatformAdminMe = (req, res) => res.json({
  success: true,
  admin: { id: req.platformAdmin.id, name: req.platformAdmin.name, email: req.platformAdmin.email },
});

const logoutPlatformAdmin = (req, res) => {
  res.clearCookie("platformAccessToken", platformCookieOptions);
  return res.json({ success: true, message: "Platform session ended." });
};

const getPlatformOverview = async (req, res, next) => {
  try {
    const [totalGyms, activeGyms, suspendedGyms, payingOrTrialGyms, invoices] = await Promise.all([
      prisma.gym.count(),
      prisma.gym.count({ where: { status: "active" } }),
      prisma.gym.count({ where: { status: "suspended" } }),
      prisma.saasSubscription.count({ where: { status: { in: ["active", "trialing"] } } }),
      prisma.platformInvoice.aggregate({
        where: { status: { in: ["pending", "overdue"] } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    return res.json({
      success: true,
      overview: {
        totalGyms,
        activeGyms,
        suspendedGyms,
        subscribedGyms: payingOrTrialGyms,
        outstandingInvoices: invoices._count._all,
        outstandingAmount: Number(invoices._sum.amount || 0),
      },
    });
  } catch (error) { return next(error); }
};

module.exports = { loginPlatformAdmin, getPlatformAdminMe, logoutPlatformAdmin, getPlatformOverview };
