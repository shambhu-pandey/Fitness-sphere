const { prisma } = require("../config/prisma");

const loadSelectedPlatformGym = async (req, res, next) => {
  try {
    const gymId = String(req.params.gymId || "");
    if (!/^[a-f0-9]{24}$/i.test(gymId)) return res.status(400).json({ success: false, message: "Invalid gym ID." });
    const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { id: true, gymName: true, slug: true, status: true } });
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    req.gym = gym;
    return next();
  } catch (error) { return next(error); }
};

module.exports = { loadSelectedPlatformGym };
