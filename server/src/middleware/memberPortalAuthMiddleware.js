const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");

const protectMemberPortal = async (req, res, next) => {
  try {
    const token = req.cookies?.memberAccessToken;
    if (!token) return res.status(401).json({ success: false, message: "Member sign-in is required." });
    let decoded;
    try { decoded = jwt.verify(token, process.env.JWT_SECRET); }
    catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return res.status(401).json({ success: false, message: "Member session is invalid or expired." });
      throw error;
    }
    if (decoded.type !== "member_portal" || typeof decoded.userId !== "string" || decoded.gymId !== req.gym.id) {
      return res.status(401).json({ success: false, message: "Member session is invalid or expired." });
    }
    const [user, member] = await Promise.all([
      prisma.user.findFirst({
        where: { id: decoded.userId, gymId: req.gym.id, role: "GYM_MEMBER", status: "active" },
        select: { id: true, gymId: true, name: true, email: true, phone: true, role: true, status: true, passwordChangedAt: true },
      }),
      prisma.member.findFirst({ where: { gymId: req.gym.id, status: "active", user: { is: { id: decoded.userId, gymId: req.gym.id, role: "GYM_MEMBER", status: "active" } } }, select: { id: true, gymId: true, userId: true, memberCode: true, dateOfBirth: true, gender: true, address: true, joiningDate: true, profileImageKey: true, status: true } }),
    ]);
    if (!user || !member || (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime())) return res.status(401).json({ success: false, message: "Member account is unavailable." });
    req.user = user;
    req.member = member;
    return next();
  } catch (error) { return next(error); }
};

module.exports = { protectMemberPortal };
