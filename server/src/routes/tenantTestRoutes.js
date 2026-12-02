
const express = require("express");
const {
  resolveTenant,
  requireActiveGym,
} = require("../middleware/tenantMiddleware");

const router = express.Router();

router.get("/context", resolveTenant, requireActiveGym, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Tenant isolation context resolved successfully.",
    tenant: {
      gymId: req.gym._id,
      gymName: req.gym.gymName,
      slug: req.gym.slug,
    },
  });
});

module.exports = router;
