
const express = require("express");

const {
  login,
  logout,
  getMe,
} = require("../controllers/authController");

const { protect } = require("../middleware/authMiddleware");

const {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const router = express.Router();

// Gym-specific login
router.post("/login", resolveTenant, requireActiveGym, login);

// Current logged-in user
router.get(
  "/me",
  resolveTenant,
  requireActiveGym,
  protect,
  verifyUserTenant,
  getMe
);

// Logout
router.post("/logout", logout);

module.exports = router;
