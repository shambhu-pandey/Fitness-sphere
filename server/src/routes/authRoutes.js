
const express = require("express");

const {
  login,
  logout,
  getMe,
} = require("../controllers/authController");

const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const rateLimit = require("express-rate-limit");
const { requestGymOwnerOtp, verifyGymOwnerOtp, setGymOwnerPassword } = require("../controllers/passwordRecoveryController");
const { gymNotificationHandlers } = require("../controllers/notificationController");

const {
  resolveTenant,
  requireOwnerBillingAccess,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const router = express.Router();
const otpRequestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false });
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: "draft-7", legacyHeaders: false });
const passwordResetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });

// Gym-specific login
router.post("/login", resolveTenant, login);
router.post("/password/otp/request", otpRequestLimiter, resolveTenant, requestGymOwnerOtp);
router.post("/password/otp/verify", otpVerifyLimiter, resolveTenant, verifyGymOwnerOtp);
router.post("/password/reset", passwordResetLimiter, resolveTenant, setGymOwnerPassword);

// Current logged-in user
router.get("/notifications", resolveTenantAndProtect, verifyUserTenant, gymNotificationHandlers.list);
router.patch("/notifications/read-all", resolveTenantAndProtect, verifyUserTenant, gymNotificationHandlers.markAllRead);
router.patch("/notifications/:id/read", resolveTenantAndProtect, verifyUserTenant, gymNotificationHandlers.markRead);
router.get("/notification-preferences", resolveTenantAndProtect, verifyUserTenant, gymNotificationHandlers.getPreference);
router.put("/notification-preferences", resolveTenantAndProtect, verifyUserTenant, gymNotificationHandlers.savePreference);
router.get(
  "/me",
  resolveTenantAndProtect,
  verifyUserTenant,
  requireOwnerBillingAccess,
  getMe
);

// Logout
router.post("/logout", logout);

module.exports = router;
