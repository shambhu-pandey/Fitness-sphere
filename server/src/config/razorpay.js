
const Razorpay = require("razorpay");

const keyId = process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.RAZORPAY_KEY_SECRET;

const isRazorpayConfigured = Boolean(keyId && keySecret);
const isRazorpayTestMode = Boolean(keyId && keyId.startsWith("rzp_test_"));
const platformFeePercent = Number(process.env.RAZORPAY_PLATFORM_FEE_PERCENT || 0);

let razorpayClient = null;

if (isRazorpayConfigured) {
  razorpayClient = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

const getRazorpay = () => {
  if (!razorpayClient) {
    throw new Error("Razorpay credentials are not configured.");
  }

  return razorpayClient;
};

const getRazorpayKeyId = () => {
  if (!keyId) {
    throw new Error("Razorpay Key ID is not configured.");
  }

  return keyId;
};

const getPlatformFeePercent = () => {
  // A Route transfer cannot contain a zero-value gym transfer. Keep the
  // platform fee below 100% so every eligible member payment has a valid
  // amount for the linked account.
  if (!Number.isFinite(platformFeePercent) || platformFeePercent < 0 || platformFeePercent >= 100) {
    return 0;
  }
  return platformFeePercent;
};

const calculatePlatformFee = (amount) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) return 0;
  return Number((numericAmount * getPlatformFeePercent() / 100).toFixed(2));
};

module.exports = {
  getRazorpay,
  getRazorpayKeyId,
  isRazorpayConfigured,
  isRazorpayTestMode,
  getPlatformFeePercent,
  calculatePlatformFee,
};
