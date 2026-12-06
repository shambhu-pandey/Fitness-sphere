const express = require("express");
const { getAnalyticsReport, getGymAnalytics } = require("../controllers/analyticsController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const { requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();
router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.use(requirePermission(PERMISSIONS.REPORTS_VIEW));
router.get("/overview", getGymAnalytics);
router.get("/reports/:reportType", getAnalyticsReport("gym"));

module.exports = router;
