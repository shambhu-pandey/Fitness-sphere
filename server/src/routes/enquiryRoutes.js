const express = require("express");
const {
  createEnquiry,
  listEnquiryAssignees,
  listEnquiries,
  updateEnquiry,
} = require("../controllers/enquiryController");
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
  "/assignees",
  requirePermission(PERMISSIONS.ENQUIRIES_VIEW),
  listEnquiryAssignees
);
router.get("/", requirePermission(PERMISSIONS.ENQUIRIES_VIEW), listEnquiries);
router.post("/", requirePermission(PERMISSIONS.ENQUIRIES_MANAGE), createEnquiry);
router.patch("/:id", requirePermission(PERMISSIONS.ENQUIRIES_MANAGE), updateEnquiry);

module.exports = router;
