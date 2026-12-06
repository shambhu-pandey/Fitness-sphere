const REQUIRED_PRODUCTION_SECRETS = ["JWT_SECRET"];
const R2_VARIABLES = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME", "R2_ENDPOINT"];

const isSet = (name) => typeof process.env[name] === "string" && process.env[name].trim().length > 0;
const parsePostgresUrl = (name, errors) => {
  if (!isSet(name)) {
    errors.push(`${name} is required in production.`);
    return;
  }
  try {
    const url = new URL(process.env[name]);
    if (!/^postgres(?:ql)?:$/.test(url.protocol)) errors.push(`${name} must use PostgreSQL.`);
    if (!["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode"))) {
      errors.push(`${name} must require TLS using sslmode=require, verify-ca, or verify-full.`);
    }
    if (name === "DIRECT_URL" && url.hostname.endsWith(".pooler.supabase.com") && Number(url.port || 5432) === 6543) {
      errors.push("DIRECT_URL must use the Supabase direct connection or session pooler, not the transaction pooler.");
    }
  } catch {
    errors.push(`${name} must be a valid PostgreSQL URL.`);
  }
};

const validateProductionEnvironment = () => {
  if (process.env.NODE_ENV !== "production") return [];
  const errors = [];
  parsePostgresUrl("DATABASE_URL", errors);
  parsePostgresUrl("DIRECT_URL", errors);
  for (const name of REQUIRED_PRODUCTION_SECRETS) {
    if (!isSet(name) || process.env[name].length < 32 || /replace|change[-_ ]?me|example/i.test(process.env[name])) {
      errors.push(`${name} must be a configured secret of at least 32 characters.`);
    }
  }
  if (isSet("DOMAIN_VERIFICATION_SECRET") && process.env.DOMAIN_VERIFICATION_SECRET.length < 32) {
    errors.push("DOMAIN_VERIFICATION_SECRET must be at least 32 characters when configured.");
  }
  if (!isSet("BASE_DOMAIN") || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(process.env.BASE_DOMAIN)) {
    errors.push("BASE_DOMAIN must be a valid platform hostname.");
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") errors.push("NODE_TLS_REJECT_UNAUTHORIZED=0 is not allowed.");
  if (isSet("PORT") && (!/^\d+$/.test(process.env.PORT) || Number(process.env.PORT) < 1 || Number(process.env.PORT) > 65535)) {
    errors.push("PORT must be an integer between 1 and 65535.");
  }
  const configuredOrigins = [process.env.CLIENT_URL, ...(process.env.CLIENT_URLS || "").split(",")].filter(Boolean);
  for (const origin of configuredOrigins) {
    try {
      const parsed = new URL(origin.trim());
      if (parsed.protocol !== "https:" || parsed.origin !== origin.trim()) errors.push("Production CLIENT_URL and CLIENT_URLS entries must be HTTPS origins without paths.");
    } catch { errors.push("Production CLIENT_URL and CLIENT_URLS entries must be valid HTTPS origins."); }
  }
  if (isSet("VITE_API_BASE_URL")) {
    if (process.env.VITE_API_BASE_URL.startsWith("/")) {
      if (process.env.VITE_API_BASE_URL.startsWith("//")) errors.push("Production VITE_API_BASE_URL must be a same-origin path or an absolute HTTPS URL.");
    } else {
      try { if (new URL(process.env.VITE_API_BASE_URL).protocol !== "https:") errors.push("Production VITE_API_BASE_URL must use HTTPS."); }
      catch { errors.push("Production VITE_API_BASE_URL must be a same-origin path or an absolute HTTPS URL."); }
    }
  }
  const edgeConfigured = isSet("EDGE_ROUTER_TOKEN") || isSet("RENDER_ORIGIN");
  if (edgeConfigured && (!isSet("EDGE_ROUTER_TOKEN") || !isSet("RENDER_ORIGIN") || process.env.EDGE_ROUTER_TOKEN.length < 32)) {
    errors.push("Cloudflare edge routing requires an HTTPS RENDER_ORIGIN and a 32+ character EDGE_ROUTER_TOKEN.");
  }
  if (isSet("RENDER_ORIGIN")) {
    try {
      const origin = new URL(process.env.RENDER_ORIGIN);
      if (origin.protocol !== "https:" || !origin.hostname.endsWith(".onrender.com") || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
        errors.push("RENDER_ORIGIN must be the HTTPS root origin of the Render service.");
      }
    } catch { errors.push("RENDER_ORIGIN must be the HTTPS root origin of the Render service."); }
  }

  const r2Count = R2_VARIABLES.filter(isSet).length;
  if (r2Count > 0 && r2Count < R2_VARIABLES.length) errors.push("R2 configuration must provide all five R2 variables or none.");
  if (r2Count === R2_VARIABLES.length) {
    try {
      const endpoint = new URL(process.env.R2_ENDPOINT);
      if (endpoint.protocol !== "https:" || endpoint.hostname.toLowerCase() !== `${process.env.R2_ACCOUNT_ID.toLowerCase()}.r2.cloudflarestorage.com`
        || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) {
        errors.push("R2_ENDPOINT must use the configured Cloudflare account over HTTPS.");
      }
    } catch {
      errors.push("R2_ENDPOINT must be a valid HTTPS URL.");
    }
  }

  const cloudflareVars = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_TARGET"];
  const cloudflareCount = cloudflareVars.filter(isSet).length;
  if (cloudflareCount > 0 && cloudflareCount < cloudflareVars.length) {
    errors.push("Cloudflare custom-domain provisioning requires CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID and CLOUDFLARE_SAAS_TARGET.");
  }
  const razorpayVariables = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"];
  const razorpayCount = razorpayVariables.filter(isSet).length;
  if (razorpayCount > 0 && razorpayCount < razorpayVariables.length) errors.push("Razorpay production configuration must provide key ID, key secret and webhook secret together.");
  return errors;
};

const assertProductionEnvironment = () => {
  const errors = validateProductionEnvironment();
  if (errors.length) {
    const error = new Error(`Production environment validation failed: ${errors.join(" ")}`);
    error.code = "PRODUCTION_ENV_INVALID";
    throw error;
  }
};

const getOptionalIntegrationStatus = () => ({
  edgeRouting: isSet("EDGE_ROUTER_TOKEN") && isSet("RENDER_ORIGIN"),
  r2: R2_VARIABLES.every(isSet),
  cloudflareCustomDomains: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_TARGET"].every(isSet),
  email: (process.env.EMAIL_PROVIDER === "resend" && isSet("RESEND_API_KEY"))
    || (process.env.EMAIL_PROVIDER === "smtp" && ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"].every(isSet)),
  razorpay: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"].every(isSet),
});

module.exports = { assertProductionEnvironment, getOptionalIntegrationStatus, validateProductionEnvironment };
