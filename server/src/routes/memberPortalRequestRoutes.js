const express = require("express");
const { resolveTenant, requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");
const { list, review } = require("../controllers/memberPortalRequestController");

const router = express.Router();
router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant, requirePermission(PERMISSIONS.MEMBERSHIPS_MANAGE));
router.get("/", list);
router.patch("/:id/review", review);
module.exports = router;
