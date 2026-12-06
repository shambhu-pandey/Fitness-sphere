const express = require("express");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");
const { createAnnouncement, listAnnouncements } = require("../controllers/memberPortalRequestController");

const router = express.Router();
router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant, requirePermission(PERMISSIONS.SETTINGS_MANAGE));
router.get("/", listAnnouncements);
router.post("/", createAnnouncement);
module.exports = router;
