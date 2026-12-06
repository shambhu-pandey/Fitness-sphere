const express = require("express");
const { getAnalyticsReport, getPlatformAnalytics } = require("../controllers/analyticsController");
const { protectPlatformAdmin } = require("../middleware/platformAuthMiddleware");

const router = express.Router();
router.use(protectPlatformAdmin);
router.get("/overview", getPlatformAnalytics);
router.get("/reports/:reportType", getAnalyticsReport("platform"));

module.exports = router;
