const express = require("express");
const { createPlan, deactivatePlan, getPlan, listPlans, updatePlan } = require("../controllers/planController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();
router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.get("/", requirePermission(PERMISSIONS.PLANS_VIEW), listPlans);
router.post("/", requirePermission(PERMISSIONS.PLANS_MANAGE), createPlan);
router.get("/:id", requirePermission(PERMISSIONS.PLANS_VIEW), getPlan);
router.patch("/:id", requirePermission(PERMISSIONS.PLANS_MANAGE), updatePlan);
router.patch("/:id/deactivate", requirePermission(PERMISSIONS.PLANS_MANAGE), deactivatePlan);

module.exports = router;
