const nodemailer = require("nodemailer");

const getSelectedProvider = () => {
  const selected = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (selected) return selected;
  return process.env.RESEND_API_KEY?.trim() ? "resend" : "smtp";
};

const getSmtpConfiguration = () => {
  const smtpHostConfigured = Boolean(process.env.SMTP_HOST?.trim());
  const smtpPort = Number(process.env.SMTP_PORT);
  const smtpPortConfigured = Boolean(process.env.SMTP_PORT?.trim()) && Number.isInteger(smtpPort) && smtpPort > 0 && smtpPort <= 65535;
  const smtpSecureConfigured = ["true", "false"].includes(process.env.SMTP_SECURE?.trim().toLowerCase());
  const smtpUserConfigured = Boolean(process.env.SMTP_USER?.trim());
  const smtpPasswordConfigured = Boolean(process.env.SMTP_PASSWORD?.trim());
  const mailFromConfigured = Boolean(process.env.MAIL_FROM?.trim());
  return {
    configured: smtpHostConfigured && smtpPortConfigured && smtpSecureConfigured && smtpUserConfigured && smtpPasswordConfigured && mailFromConfigured,
    smtpHostConfigured,
    smtpPortConfigured,
    smtpSecureConfigured,
    smtpUserConfigured,
    smtpPasswordConfigured,
  };
};

const getEmailConfigurationStatus = () => {
  const provider = getSelectedProvider();
  const mailFromConfigured = Boolean(process.env.MAIL_FROM?.trim());
  const resendApiKeyConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const smtp = getSmtpConfiguration();
  const configured = provider === "resend"
    ? resendApiKeyConfigured && mailFromConfigured
    : provider === "smtp" && smtp.configured;
  return {
    provider,
    configured,
    resendApiKeyConfigured,
    mailFromConfigured,
    smtpHostConfigured: smtp.smtpHostConfigured,
    smtpPortConfigured: smtp.smtpPortConfigured,
    smtpSecureConfigured: smtp.smtpSecureConfigured,
    smtpUserConfigured: smtp.smtpUserConfigured,
    smtpPasswordConfigured: smtp.smtpPasswordConfigured,
  };
};

const isEmailConfigured = () => getEmailConfigurationStatus().configured;

const getTransporter = () => {
  if (getSelectedProvider() !== "smtp" || !isEmailConfigured()) throw Object.assign(new Error("SMTP is not configured."), { code: "EMAIL_NOT_CONFIGURED" });
  const port = Number(process.env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SMTP_PORT is invalid.");
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST.trim(),
    port,
    secure: process.env.SMTP_SECURE.trim().toLowerCase() === "true" || port === 465,
    auth: { user: process.env.SMTP_USER.trim(), pass: process.env.SMTP_PASSWORD.trim() },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: { minVersion: "TLSv1.2" },
  });
};

const sendWithResend = async ({ to, subject, html, text }) => {
  if (!isEmailConfigured() || getSelectedProvider() !== "resend") {
    throw Object.assign(new Error("Resend is not configured."), { code: "EMAIL_NOT_CONFIGURED" });
  }
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: process.env.MAIL_FROM.trim(), to: Array.isArray(to) ? to : [to], subject, html, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "EMAIL_PROVIDER_TIMEOUT" : "EMAIL_PROVIDER_NETWORK_ERROR";
    throw Object.assign(new Error("Resend request failed."), { code });
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error("Resend rejected the message."), { code: `RESEND_HTTP_${response.status}` });
  }
  if (typeof result?.id !== "string" || !result.id) {
    throw Object.assign(new Error("Resend returned no message identifier."), { code: "EMAIL_PROVIDER_INVALID_RESPONSE" });
  }
  return { accepted: Array.isArray(to) ? to : [to], messageId: result.id, provider: "resend" };
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

const sendFitnessSphereEmail = async ({ to, subject, heading, paragraphs, actionUrl, actionLabel, portal = "GYM MANAGEMENT PLATFORM", gymBrand }) => {
  const safeParagraphs = paragraphs.map((paragraph) => `<p style="margin:0 0 16px;color:#c5cbd3;font-size:15px;line-height:1.65">${escapeHtml(paragraph)}</p>`).join("");
  const brandColor = /^#[0-9a-f]{6}$/i.test(gymBrand?.primaryColor || "") ? gymBrand.primaryColor : "#e2b95f";
  const brand = gymBrand?.gymName
    ? `<div style="font-size:23px;font-weight:700;color:${brandColor}">${escapeHtml(gymBrand.gymName)}</div><div style="margin-top:5px;color:#9da7b3;font-size:11px;letter-spacing:2px">MEMBER COMMUNICATIONS · FITNESS SPHERE</div>`
    : `<div style="font-size:23px;font-weight:700;color:#fff">Fitness<span style="color:#e2b95f">Sphere</span></div><div style="margin-top:5px;color:#9da7b3;font-size:11px;letter-spacing:2px">${escapeHtml(portal)}</div>`;
  const action = actionUrl && actionLabel
    ? `<p style="margin:28px 0"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#e2b95f;color:#111;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700">${escapeHtml(actionLabel)}</a></p><p style="margin:0 0 16px;color:#9da7b3;font-size:13px;line-height:1.6">If the button does not work, copy this link into your browser:<br><a style="color:#e2b95f;word-break:break-all" href="${escapeHtml(actionUrl)}">${escapeHtml(actionUrl)}</a></p>`
    : "";
  const footer = gymBrand?.gymName ? "Powered by Fitness Sphere · One Platform. Every Gym." : "Fitness Sphere · One Platform. Every Gym.";
  const html = `<!doctype html><html><body style="margin:0;background:#101112;font-family:Arial,sans-serif;color:#f5f5f5"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#101112;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#191a1b;border:1px solid #38332a;border-radius:16px;padding:32px"><tr><td>${brand}<h1 style="margin:32px 0 20px;font-size:25px;color:#fff">${escapeHtml(heading)}</h1>${safeParagraphs}${action}<p style="margin:28px 0 0;padding-top:18px;border-top:1px solid #303234;color:#929aa4;font-size:12px;line-height:1.6">${escapeHtml(footer)}</p></td></tr></table></td></tr></table></body></html>`;
  const text = [gymBrand?.gymName || "Fitness Sphere", portal, "", heading, "", ...paragraphs, ...(actionUrl ? ["", `${actionLabel}: ${actionUrl}`] : []), "", footer].join("\n");
  if (getSelectedProvider() === "resend") return sendWithResend({ to, subject, html, text });
  if (getSelectedProvider() !== "smtp") throw Object.assign(new Error("Email provider selection is invalid."), { code: "EMAIL_PROVIDER_INVALID" });
  return getTransporter().sendMail({ from: process.env.MAIL_FROM.trim(), to, subject, text, html });
};

const verifyEmailConfiguration = async () => {
  if (!isEmailConfigured()) throw Object.assign(new Error("Email provider is not configured."), { code: "EMAIL_NOT_CONFIGURED" });
  // Resend authenticates each API request; the setup test below performs an actual send.
  if (getSelectedProvider() === "resend") return true;
  return getTransporter().verify();
};

const sendEmailSetupTest = async (recipient) => {
  if (!isEmailConfigured()) {
    throw Object.assign(new Error("Email delivery is not configured. Set the platform email provider settings before creating a Gym Owner."), { status: 503, code: "EMAIL_NOT_CONFIGURED" });
  }
  try {
    await verifyEmailConfiguration();
    const result = await sendFitnessSphereEmail({
      to: recipient,
      subject: "Fitness Sphere email setup test",
      heading: "Email delivery is ready",
      paragraphs: ["This test confirms Fitness Sphere can authenticate with its configured email provider and send messages."],
      portal: "PLATFORM EMAIL TEST",
    });
    if (!Array.isArray(result.accepted) || result.accepted.length === 0) throw Object.assign(new Error("The email provider did not accept the test message."), { code: "EMAIL_NOT_ACCEPTED" });
    return { accepted: true };
  } catch {
    throw Object.assign(new Error("Fitness Sphere could not authenticate with the configured email provider or send its test email. Check the platform email settings and try again."), { status: 503, code: "EMAIL_DELIVERY_UNAVAILABLE" });
  }
};

module.exports = { getEmailConfigurationStatus, isEmailConfigured, sendFitnessSphereEmail, verifyEmailConfiguration, sendEmailSetupTest };
