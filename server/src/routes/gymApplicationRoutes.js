const express = require("express");
const rateLimit = require("express-rate-limit");
const { submitGymApplication } = require("../controllers/gymApplicationController");

const router = express.Router();
const applicationLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false });
router.post("/", applicationLimiter, submitGymApplication);

module.exports = router;
