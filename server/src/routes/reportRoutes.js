const express = require("express");
const { getReportOverview } = require("../controllers/reportController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const {
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.get(
  "/overview",
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  getReportOverview
);

module.exports = router;
