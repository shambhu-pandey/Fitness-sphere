const passwordRecoveryService = require("../services/passwordRecoveryService");

const genericRequestMessage = "If the account is eligible, a verification code can be sent to its registered email.";
const providerUnavailableMessage = "Password recovery email is temporarily unavailable. Contact Fitness Sphere support.";
const invalidCodeMessage = "The verification code is invalid or expired. Request a new code.";
const passwordMessage = "Use at least 10 characters with uppercase, lowercase, and a number.";

const makeRequestOtpHandler = (portal) => async (req, res, next) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 150) return res.status(400).json({ success: false, message: "Enter a valid email address." });
    const result = await passwordRecoveryService.requestOtp({ email, portal, gymId: portal === "gym" ? req.gym.id : undefined });
    if (!result.emailDeliveryConfigured) return res.status(503).json({ success: false, code: "EMAIL_DELIVERY_UNAVAILABLE", message: providerUnavailableMessage });
    if (result.coolingDown) return res.status(429).json({ success: false, message: "Please wait before requesting another verification code." });
    return res.json({ success: true, message: genericRequestMessage });
  } catch (error) {
    if (error.code === "EMAIL_DELIVERY_UNAVAILABLE") {
      return res.status(503).json({ success: false, code: error.code, message: providerUnavailableMessage });
    }
    return next(error);
  }
};

const makeVerifyOtpHandler = (portal) => async (req, res, next) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const otp = req.body?.otp;
    if (!email || email.length > 150 || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, message: invalidCodeMessage });
    }
    const result = await passwordRecoveryService.verifyOtp({ email, otp, portal, gymId: portal === "gym" ? req.gym.id : undefined });
    return res.json({ success: true, verificationToken: result.verificationToken });
  } catch (error) {
    if (error.code === "OTP_INVALID") return res.status(400).json({ success: false, message: invalidCodeMessage });
    return next(error);
  }
};

const makeSetPasswordHandler = (portal) => async (req, res, next) => {
  try {
    const { verificationToken, password } = req.body || {};
    if (typeof verificationToken !== "string" || verificationToken.length < 40 || verificationToken.length > 100
      || typeof password !== "string" || password.length < 10 || password.length > 128
      || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
      return res.status(400).json({ success: false, message: passwordMessage });
    }
    await passwordRecoveryService.resetPasswordWithOtp({ verificationToken, password, portal, gymId: portal === "gym" ? req.gym.id : undefined });
    return res.json({ success: true, message: "Password updated. Sign in with your new password." });
  } catch (error) {
    if (error.code === "OTP_INVALID") return res.status(400).json({ success: false, message: invalidCodeMessage });
    return next(error);
  }
};

module.exports = {
  requestGymOwnerOtp: makeRequestOtpHandler("gym"),
  verifyGymOwnerOtp: makeVerifyOtpHandler("gym"),
  setGymOwnerPassword: makeSetPasswordHandler("gym"),
  requestPlatformAdminOtp: makeRequestOtpHandler("platform"),
  verifyPlatformAdminOtp: makeVerifyOtpHandler("platform"),
  setPlatformAdminPassword: makeSetPasswordHandler("platform"),
};
