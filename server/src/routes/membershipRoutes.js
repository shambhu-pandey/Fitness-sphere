
const express = require("express");

const {
  createMembership,
  listMemberships,
  getMembership,
  getMemberMemberships,
  renewMembership,
  cancelMembership,
} = require("../controllers/membershipController");

const { resolveTenantAndProtect } = require("../middleware/authMiddleware");

const {
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);

// List and create memberships
router.get("/", requirePermission(PERMISSIONS.MEMBERSHIPS_VIEW), listMemberships);
router.post("/", requirePermission(PERMISSIONS.MEMBERSHIPS_MANAGE), createMembership);

// Member membership history
router.get("/member/:memberId", requirePermission(PERMISSIONS.MEMBERSHIPS_VIEW), getMemberMemberships);

// Individual membership operations
router.get("/:id", requirePermission(PERMISSIONS.MEMBERSHIPS_VIEW), getMembership);
router.post("/:id/renew", requirePermission(PERMISSIONS.MEMBERSHIPS_MANAGE), renewMembership);
router.patch("/:id/cancel", requirePermission(PERMISSIONS.MEMBERSHIPS_MANAGE), cancelMembership);

module.exports = router;
