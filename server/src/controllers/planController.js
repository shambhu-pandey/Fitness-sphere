const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { createMembershipPlanSchema, updateMembershipPlanSchema, parseListQuery } = require("../validators/membershipPlanValidator");

const idPattern = /^[0-9a-f]{24}$/i;
const serialize = (plan) => ({
  ...plan,
  _id: plan.id,
  price: Number(plan.price),
});
const invalid = (res, errors) => res.status(400).json({ success: false, message: "Invalid membership plan details.", errors });

const listPlans = async (req, res, next) => {
  try {
    const parsed = parseListQuery(req.query);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid pagination or filter values." });
    const { page, limit, search, status } = parsed.data;
    const where = { gymId: req.gym.id };
    if (status !== "all") where.status = status;
    if (search) where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
    const [plans, total] = await Promise.all([
      prisma.membershipPlan.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }),
      prisma.membershipPlan.count({ where }),
    ]);
    return res.json({ success: true, plans: plans.map(serialize), total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (error) { return next(error); }
};

const getPlan = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Membership plan not found." });
    const plan = await prisma.membershipPlan.findFirst({ where: { id: req.params.id, gymId: req.gym.id } });
    if (!plan) return res.status(404).json({ success: false, message: "Membership plan not found." });
    return res.json({ success: true, plan: serialize(plan) });
  } catch (error) { return next(error); }
};

const createPlan = async (req, res, next) => {
  try {
    const parsed = createMembershipPlanSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const plan = await prisma.membershipPlan.create({ data: { ...parsed.data, isPublic: true, id: generateObjectId(), gymId: req.gym.id } });
    return res.status(201).json({ success: true, plan: serialize(plan) });
  } catch (error) { return next(error); }
};

const updatePlan = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Membership plan not found." });
    const existing = await prisma.membershipPlan.findFirst({ where: { id: req.params.id, gymId: req.gym.id } });
    if (!existing) return res.status(404).json({ success: false, message: "Membership plan not found." });
    const candidate = { ...req.body };
    if (candidate.type && (!Object.hasOwn(candidate, "durationValue") || !Object.hasOwn(candidate, "durationUnit"))) {
      candidate.durationValue = candidate.durationValue ?? existing.durationValue;
      candidate.durationUnit = candidate.durationUnit ?? existing.durationUnit;
    }
    const parsed = updateMembershipPlanSchema.safeParse(candidate);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const nextState = { ...existing, ...parsed.data };
    const fullValidation = createMembershipPlanSchema.safeParse({
      name: nextState.name,
      description: nextState.description,
      type: nextState.type,
      durationValue: nextState.durationValue,
      durationUnit: nextState.durationUnit,
      price: Number(nextState.price),
      benefits: nextState.benefits,
    });
    if (!fullValidation.success) return invalid(res, fullValidation.error.flatten());
    const plan = await prisma.membershipPlan.update({ where: { gymId_id: { gymId: req.gym.id, id: req.params.id } }, data: parsed.data });
    return res.json({ success: true, plan: serialize(plan) });
  } catch (error) { return next(error); }
};

const deactivatePlan = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Membership plan not found." });
    const result = await prisma.membershipPlan.updateMany({ where: { id: req.params.id, gymId: req.gym.id }, data: { status: "inactive" } });
    if (!result.count) return res.status(404).json({ success: false, message: "Membership plan not found." });
    return res.json({ success: true, message: "Membership plan deactivated." });
  } catch (error) { return next(error); }
};

module.exports = { listPlans, getPlan, createPlan, updatePlan, deactivatePlan, serialize };
