
const express = require("express");

const { createStaff, getStaff } = require("../controllers/staffController");
const { protect, authorizeRoles } = require("../middleware/authMiddleware");

const {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const router = express.Router();

router.use(resolveTenant, requireActiveGym, protect, verifyUserTenant);
router.use(authorizeRoles("GYM_OWNER"));

router.post("/", createStaff);
router.get("/", getStaff);

module.exports = router;
