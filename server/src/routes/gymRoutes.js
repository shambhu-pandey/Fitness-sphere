const express = require("express");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const { denyTenantWebsiteManagement } = require("../middleware/tenantWebsiteManagementMiddleware");
const { getOwnerPublicWebsiteLink } = require("../controllers/gymWebsiteController");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();
router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.get("/public-link", getOwnerPublicWebsiteLink);
router.all(["/logo-url", "/logo", "/profile", "/website", "/website/content", "/website/publish", "/media/:kind", "/media/:kind/:assetId"], requirePermission(PERMISSIONS.SETTINGS_MANAGE), denyTenantWebsiteManagement);

module.exports = router;
