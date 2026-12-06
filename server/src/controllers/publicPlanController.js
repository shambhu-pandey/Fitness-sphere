const { prisma } = require("../config/prisma");

const listPublicPlans = async (req, res, next) => {
  try {
    const plans = await prisma.membershipPlan.findMany({
      where: { gymId: req.gym.id, status: "active", isPublic: true },
      orderBy: [{ price: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, description: true, type: true, durationValue: true, durationUnit: true, price: true, benefits: true },
    });
    return res.json({ success: true, gym: { name: req.gym.gymName }, plans: plans.map((plan) => ({ ...plan, _id: plan.id, price: Number(plan.price) })) });
  } catch (error) { return next(error); }
};

module.exports = { listPublicPlans };
