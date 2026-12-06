const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { verifyWebsiteDeployment } = require("../services/websiteDeploymentVerification");

const getPlatformWebsites = async (req, res, next) => {
  try {
    const query = req.query || {};
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 50)));
    const search = String(query.search || "").trim().slice(0, 100);
    const where = search ? { OR: [
      { gymName: { contains: search, mode: "insensitive" } },
      { slug: { contains: search, mode: "insensitive" } },
      { domains: { some: { hostname: { contains: search, mode: "insensitive" } } } },
    ] } : {};
    const [gyms, total] = await Promise.all([prisma.gym.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, gymName: true, slug: true, status: true, websiteDraft: true,
        websitePublishedAt: true,
        domains: { where: { isPrimary: true }, select: { hostname: true, status: true, verifiedAt: true, activatedAt: true }, take: 1 },
      },
    }), prisma.gym.count({ where })]);
    const websites = gyms.map((gym) => {
      const domain = gym.domains[0] || null;
      const published = Boolean(gym.websitePublishedAt);
      const status = gym.status === "suspended" ? "suspended"
        : !published && !gym.websiteDraft ? "website_not_created"
          : gym.websiteDraft ? "draft"
            : published && domain?.status === "active" && domain.verifiedAt && domain.activatedAt ? "published"
              : "deployment_pending";
      return {
        id: gym.id, gymName: gym.gymName, slug: gym.slug, gymStatus: gym.status,
        websiteStatus: status, publishedAt: gym.websitePublishedAt,
        hasDraft: Boolean(gym.websiteDraft), domain,
        // No DNS/HTTPS/content probe is implemented, so this API never labels a site live.
      };
    });
    return res.json({ success: true, websites, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { return next(error); }
};

module.exports = { getPlatformWebsites };

const listGymMembershipPlans = async (req, res, next) => {
  try {
    const plans = await prisma.membershipPlan.findMany({
      where: { gymId: req.gym.id }, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      select: { id: true, name: true, description: true, type: true, durationValue: true, durationUnit: true, price: true, status: true, isPublic: true },
    });
    return res.json({ success: true, plans: plans.map((plan) => ({ ...plan, price: Number(plan.price) })) });
  } catch (error) { return next(error); }
};

const updateGymPlanVisibility = async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(String(req.params.planId || ""))) return res.status(400).json({ success: false, message: "Invalid membership plan ID." });
    if (typeof req.body?.isPublic !== "boolean") return res.status(400).json({ success: false, message: "isPublic must be true or false." });
    const where = { gymId: req.gym.id, id: req.params.planId };
    const current = await prisma.membershipPlan.findFirst({ where, select: { id: true, name: true, isPublic: true } });
    if (!current) return res.status(404).json({ success: false, message: "Membership plan not found for this gym." });
    const plan = await prisma.$transaction(async (tx) => {
      const updated = await tx.membershipPlan.update({ where: { gymId_id: where }, data: { isPublic: req.body.isPublic }, select: { id: true, name: true, status: true, isPublic: true } });
      await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId: req.platformAdmin.id, action: "gym.website.plan_visibility_updated",
        entityType: "membershipPlan", entityId: current.id,
        metadata: { gymId: req.gym.id, planName: current.name, from: current.isPublic, to: updated.isPublic },
      } });
      return updated;
    });
    return res.json({ success: true, plan });
  } catch (error) { return next(error); }
};

module.exports.listGymMembershipPlans = listGymMembershipPlans;
module.exports.updateGymPlanVisibility = updateGymPlanVisibility;

const verifyGymWebsiteDeployment = async (req, res, next) => {
  try {
    const gym = await prisma.gym.findUnique({ where: { id: req.gym.id }, select: { id: true, slug: true, status: true, websitePublishedAt: true } });
    const domain = await prisma.gymDomain.findFirst({ where: { gymId: req.gym.id, isPrimary: true }, select: { hostname: true, status: true, verifiedAt: true, activatedAt: true } });
    if (gym.status !== "active") return res.json({ success: true, status: "suspended", live: false, domain, error: "The gym is suspended or inactive." });
    if (!gym.websitePublishedAt) return res.json({ success: true, status: "website_not_created", live: false, domain, error: "Publish the website before checking deployment." });
    const mappingReady = Boolean(domain && domain.status === "active" && domain.verifiedAt && domain.activatedAt);
    if (!mappingReady) return res.json({ success: true, status: "deployment_pending", live: false, domain, error: "Primary domain DNS mapping is pending verification or activation." });
    const deployment = await verifyWebsiteDeployment({ hostname: domain.hostname, expectedSlug: gym.slug });
    return res.json({ success: true, status: deployment.live ? "live" : "deployment_failed", live: deployment.live, domain, deployment, error: deployment.error });
  } catch (error) { return next(error); }
};

module.exports.verifyGymWebsiteDeployment = verifyGymWebsiteDeployment;
