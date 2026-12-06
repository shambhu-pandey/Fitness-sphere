const express = require("express");
const {
  cancelSaasSubscription,
  createSubscriptionCheckout,
  getSubscriptionOverview,
  verifySubscriptionCheckout,
} = require("../controllers/saasBillingController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { verifyUserTenant } = require("../middleware/tenantMiddleware");
const { downloadSaasInvoice } = require("../controllers/documentController");
const { listGymCommunicationHistory } = require("../controllers/emailDeliveryController");

const router = express.Router();

const requireGymOwner = (req, res, next) => {
  if (req.user.role !== "GYM_OWNER") {
    return res.status(403).json({
      success: false,
      message: "Only the gym owner can manage the SaaS subscription.",
    });
  }
  return next();
};

router.use(resolveTenantAndProtect, verifyUserTenant, requireGymOwner);
router.get("/subscription", getSubscriptionOverview);
router.get("/communications", listGymCommunicationHistory);
router.get("/invoices/:id.pdf", downloadSaasInvoice);
router.post("/subscription/checkout", createSubscriptionCheckout);
router.post("/subscription/verify", verifySubscriptionCheckout);
router.post("/subscription/cancel", cancelSaasSubscription);

module.exports = router;
