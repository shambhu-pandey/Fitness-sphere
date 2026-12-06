
const express = require("express");

const {
  resolveTenant,
  requireActiveGym,
} = require("../middleware/tenantMiddleware");

const router = express.Router();
const { listPublicPlans } = require("../controllers/publicPlanController");
const { getPublicGymSite, listPublicMedia } = require("../controllers/publicGymController");
const { createPublicEnquiry } = require("../controllers/enquiryController");
const rateLimit = require("express-rate-limit");

const publicTenant = (req, res, next) => resolveTenant(req, res, (error) => {
  if (error) return next(error);
  if (req.gym.websitePublishedAt === null) return res.status(404).json({ success: false, code: "WEBSITE_NOT_PUBLISHED", message: "This gym website is not published." });
  return requireActiveGym(req, res, (activeError) => {
    if (activeError) return next(activeError);
    if (req.method === "GET") {
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
      res.vary("Host");
      res.vary("X-Tenant-Slug");
    }
    return next();
  });
});

const enquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false });

router.get("/site", publicTenant, getPublicGymSite);
router.get("/gallery", publicTenant, listPublicMedia("gallery"));
router.get("/facilities", publicTenant, listPublicMedia("facilities"));
router.get("/trainers", publicTenant, listPublicMedia("trainers"));
router.post("/enquiries", publicTenant, enquiryLimiter, createPublicEnquiry);
router.get("/plans", publicTenant, listPublicPlans);

// Get public gym information
router.get("/", publicTenant, (req, res) => {
  res.status(200).json({
    success: true,
    gym: {
      id: req.gym._id,
      name: req.gym.gymName,
      slug: req.gym.slug,
      timezone: req.gym.timezone,
      status: req.gym.status,
    },
  });
});

module.exports = router;
