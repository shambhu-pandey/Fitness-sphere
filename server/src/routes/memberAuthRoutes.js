const express = require("express");
const rateLimit = require("express-rate-limit");
const { resolveTenant, requireActiveGym } = require("../middleware/tenantMiddleware");
const { context, login, logout } = require("../controllers/memberPortalController");

const router = express.Router();
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
router.use(resolveTenant, requireActiveGym);
router.get("/context", context);
router.post("/login", loginLimit, login);
router.post("/logout", logout);
module.exports = router;
