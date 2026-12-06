
const express = require("express");

const { createStaff, getStaff } = require("../controllers/staffController");
const { resolveTenantAndProtect, authorizeRoles } = require("../middleware/authMiddleware");

const {
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.use(authorizeRoles("GYM_OWNER"));

router.post("/", createStaff);
router.get("/", getStaff);

module.exports = router;
