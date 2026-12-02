
const express = require("express");

const {
  resolveTenant,
  requireActiveGym,
} = require("../middleware/tenantMiddleware");

const router = express.Router();

// Get public gym information
router.get("/", resolveTenant, requireActiveGym, (req, res) => {
  res.status(200).json({
    success: true,
    gym: {
      id: req.gym._id,
      name: req.gym.gymName,
      slug: req.gym.slug,
      timezone: req.gym.timezone,
      status: req.gym.status,
    },
  });
});

module.exports = router;
