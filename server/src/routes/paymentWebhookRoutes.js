const express = require("express");
const {
  handleRazorpayWebhook,
} = require("../controllers/paymentWebhookController");

const router = express.Router();

router.post("/", handleRazorpayWebhook);

module.exports = router;