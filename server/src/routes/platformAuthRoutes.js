const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getPlatformAdminMe,
  getPlatformOverview,
  loginPlatformAdmin,
  logoutPlatformAdmin,
} = require("../controllers/platformAuthController");
const { protectPlatformAdmin } = require("../middleware/platformAuthMiddleware");
const { requestPlatformAdminOtp, verifyPlatformAdminOtp, setPlatformAdminPassword } = require("../controllers/passwordRecoveryController");
const { platformNotificationHandlers } = require("../controllers/notificationController");

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
const otpRequestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false });
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: "draft-7", legacyHeaders: false });
const passwordResetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });

router.post("/login", loginLimiter, loginPlatformAdmin);
router.post("/password/otp/request", otpRequestLimiter, requestPlatformAdminOtp);
router.post("/password/otp/verify", otpVerifyLimiter, verifyPlatformAdminOtp);
router.post("/password/reset", passwordResetLimiter, setPlatformAdminPassword);
router.get("/notifications", protectPlatformAdmin, platformNotificationHandlers.list);
router.patch("/notifications/read-all", protectPlatformAdmin, platformNotificationHandlers.markAllRead);
router.patch("/notifications/:id/read", protectPlatformAdmin, platformNotificationHandlers.markRead);
router.get("/notification-preferences", protectPlatformAdmin, platformNotificationHandlers.getPreference);
router.put("/notification-preferences", protectPlatformAdmin, platformNotificationHandlers.savePreference);
router.post("/logout", logoutPlatformAdmin);
router.get("/me", protectPlatformAdmin, getPlatformAdminMe);
router.get("/overview", protectPlatformAdmin, getPlatformOverview);

module.exports = router;
