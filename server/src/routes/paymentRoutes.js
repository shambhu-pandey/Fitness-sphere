const express = require("express");

const {
  createOrder,
  createMemberOrder,
  verifyPayment,
  verifyMemberPayment,
  createOfflinePayment,
  approveOfflinePayment,
  refundPayment,
  getPaymentAccount,
  requestPaymentAccount,
  getPayment,
  listPayments,
  listMyPayments,
  getMyPayment,
} = require("../controllers/paymentController");
const { downloadGymPaymentReceipt, downloadMyPaymentReceipt } = require("../controllers/documentController");

const { resolveTenantAndProtect, authorizeRoles } = require("../middleware/authMiddleware");
const {
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);

// Member self-service routes are intentionally separate from staff payment routes.
router.post("/member/create-order", authorizeRoles("GYM_MEMBER"), createMemberOrder);
router.post("/member/verify", authorizeRoles("GYM_MEMBER"), verifyMemberPayment);
router.get("/member", authorizeRoles("GYM_MEMBER"), listMyPayments);
router.get("/member/:id/receipt", authorizeRoles("GYM_MEMBER"), downloadMyPaymentReceipt);
router.get("/member/:id", authorizeRoles("GYM_MEMBER"), getMyPayment);

router.get("/account", requirePermission(PERMISSIONS.PAYMENTS_VIEW), getPaymentAccount);
router.post("/account/request", requirePermission(PERMISSIONS.PAYMENTS_CREATE), requestPaymentAccount);

router.post(
  "/create-order",
  requirePermission(PERMISSIONS.PAYMENTS_CREATE),
  createOrder
);

router.post(
  "/verify",
  requirePermission(PERMISSIONS.PAYMENTS_CREATE),
  verifyPayment
);

router.post(
  "/offline",
  requirePermission(PERMISSIONS.PAYMENTS_CREATE),
  createOfflinePayment
);

router.get(
  "/",
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  listPayments
);

router.post(
  "/:id/approve-offline",
  requirePermission(PERMISSIONS.PAYMENTS_APPROVE),
  approveOfflinePayment
);

router.post(
  "/:id/refund",
  requirePermission(PERMISSIONS.PAYMENTS_REFUND),
  refundPayment
);

router.get(
  "/:id/receipt.pdf",
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  downloadGymPaymentReceipt
);

router.get(
  "/:id/receipt",
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  getPayment
);

router.get(
  "/:id",
  requirePermission(PERMISSIONS.PAYMENTS_VIEW),
  getPayment
);

module.exports = router;
