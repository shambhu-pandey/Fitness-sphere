
const express = require("express");

const {
  createMember,
  getMembers,
  getMemberById,
  updateMember,
  deactivateMember,
} = require("../controllers/memberController");

const { protect } = require("../middleware/authMiddleware");
const { authenticateMemberList } = require("../middleware/memberListMiddleware");
const { deleteMemberImage, getMemberImageUrl, uploadMemberImage } = require("../controllers/memberImageController");
const { upload } = require("../middleware/fileUploadMiddleware");

const {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const { requirePermission } = require("../middleware/permissionMiddleware");

const PERMISSIONS = require("../config/permissions");

const router = express.Router();

// Tenant and authentication protection
router.use(resolveTenant, requireActiveGym);

// Create member
router.post(
  "/",
  protect,
  verifyUserTenant,
  requirePermission(PERMISSIONS.MEMBERS_CREATE),
  createMember
);

// Get all members
router.get(
  "/",
  authenticateMemberList,
  verifyUserTenant,
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  getMembers
);

// The list handler above authenticates as part of its single read query.
// Other member operations retain the regular active-user database check.
router.use(protect, verifyUserTenant);

router.get(
  "/:id/profile-image",
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  getMemberImageUrl
);
router.post(
  "/:id/profile-image",
  requirePermission(PERMISSIONS.MEMBERS_UPDATE),
  upload.single("file"),
  uploadMemberImage
);
router.delete(
  "/:id/profile-image",
  requirePermission(PERMISSIONS.MEMBERS_UPDATE),
  deleteMemberImage
);

// Get member by ID
router.get(
  "/:id",
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  getMemberById
);

// Update member
router.patch(
  "/:id",
  requirePermission(PERMISSIONS.MEMBERS_UPDATE),
  updateMember
);

// Deactivate member (soft delete)
router.patch(
  "/:id/deactivate",
  requirePermission(PERMISSIONS.MEMBERS_DELETE),
  deactivateMember
);

module.exports = router;
