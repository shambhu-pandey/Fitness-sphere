const express = require("express");
const { protectPlatformAdmin } = require("../middleware/platformAuthMiddleware");
const { loadSelectedPlatformGym } = require("../middleware/platformGymMiddleware");
const { getPlatformWebsites, listGymMembershipPlans, updateGymPlanVisibility, verifyGymWebsiteDeployment } = require("../controllers/platformWebsiteController");
const { deleteGymMedia, getGymWebsiteSettings, publishGymWebsite, updateGymProfile, updateGymWebsiteSettings, updateWebsiteContent, uploadGymMedia } = require("../controllers/gymWebsiteController");
const { deleteGymLogo, uploadGymLogo } = require("../controllers/gymLogoController");
const { upload, mediaUpload } = require("../middleware/fileUploadMiddleware");
const {
  createSaasPlan, getControlOverview, getPlatformGym, listPlatformAuditLogs,
  listPlatformDomains, listPlatformGyms, listPlatformSubscriptions, listSaasPlans,
  updatePlatformGymStatus, updatePlatformSubscription, updateSaasPlan,
} = require("../controllers/platformControlController");
const { listPaymentAccounts, updatePaymentAccountStatus, listPlatformPayments } = require("../controllers/platformPaymentController");
const { listPlatformInvoices, downloadPlatformInvoice } = require("../controllers/documentController");
const { listPlatformEmailJobs, retryPlatformEmailJob } = require("../controllers/emailDeliveryController");
const { registerCustomDomain, verifyGymDomain } = require("../controllers/platformDomainController");

const router = express.Router();
router.use(protectPlatformAdmin);
router.get("/overview", getControlOverview);
router.get("/gyms", listPlatformGyms);
router.get("/gyms/:id", getPlatformGym);
router.patch("/gyms/:id/status", updatePlatformGymStatus);
router.get("/plans", listSaasPlans);
router.post("/plans", createSaasPlan);
router.patch("/plans/:id", updateSaasPlan);
router.get("/subscriptions", listPlatformSubscriptions);
router.patch("/subscriptions/:id", updatePlatformSubscription);
router.get("/payment-accounts", listPaymentAccounts);
router.patch("/payment-accounts/:gymId", updatePaymentAccountStatus);
router.get("/platform-payments", listPlatformPayments);
router.get("/invoices", listPlatformInvoices);
router.get("/invoices/:id.pdf", downloadPlatformInvoice);
router.get("/email-delivery", listPlatformEmailJobs);
router.post("/email-delivery/:id/retry", retryPlatformEmailJob);
router.get("/domains", listPlatformDomains);
router.get("/audit-logs", listPlatformAuditLogs);
router.get("/websites", getPlatformWebsites);
router.get("/websites/:gymId/deployment-status", loadSelectedPlatformGym, verifyGymWebsiteDeployment);
router.post("/websites/:gymId/domains", loadSelectedPlatformGym, registerCustomDomain);
router.post("/websites/:gymId/domains/:domainId/verify", loadSelectedPlatformGym, verifyGymDomain);
router.get("/websites/:gymId", loadSelectedPlatformGym, getGymWebsiteSettings);
router.get("/websites/:gymId/plans", loadSelectedPlatformGym, listGymMembershipPlans);
router.patch("/websites/:gymId/plans/:planId/visibility", loadSelectedPlatformGym, updateGymPlanVisibility);
router.patch("/websites/:gymId/profile", loadSelectedPlatformGym, updateGymProfile);
router.patch("/websites/:gymId/website", loadSelectedPlatformGym, updateGymWebsiteSettings);
router.patch("/websites/:gymId/content", loadSelectedPlatformGym, updateWebsiteContent);
router.post("/websites/:gymId/publish", loadSelectedPlatformGym, publishGymWebsite);
router.post("/websites/:gymId/logo", loadSelectedPlatformGym, upload.single("file"), uploadGymLogo);
router.delete("/websites/:gymId/logo", loadSelectedPlatformGym, deleteGymLogo);
router.post("/websites/:gymId/media/:kind", loadSelectedPlatformGym, mediaUpload.array("files", 12), uploadGymMedia);
router.delete("/websites/:gymId/media/:kind/:assetId", loadSelectedPlatformGym, deleteGymMedia);

module.exports = router;
