const normalizeHostname = (hostname) => String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
const HOSTNAME_PATTERN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

const getCloudflareConfig = () => {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ZONE_ID: zoneId, CLOUDFLARE_SAAS_TARGET: saasTarget } = process.env;
  if (!token || !zoneId || !saasTarget) {
    throw Object.assign(new Error("Custom domain provisioning is not configured."), { status: 503, code: "CLOUDFLARE_NOT_CONFIGURED" });
  }
  const target = normalizeHostname(saasTarget);
  if (!HOSTNAME_PATTERN.test(target)) throw Object.assign(new Error("Cloudflare SaaS routing is not configured."), { status: 503, code: "CLOUDFLARE_NOT_CONFIGURED" });
  return { token, zoneId, saasTarget: target };
};

const cloudflareRequest = async (pathname, { method = "GET", body } = {}) => {
  const { token } = getCloudflareConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CLOUDFLARE_API}${pathname}`, {
      method,
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true) {
      const code = payload?.errors?.[0]?.code;
      throw Object.assign(new Error("Cloudflare did not accept the domain request."), {
        status: response.status >= 500 ? 503 : 502,
        code: Number.isInteger(code) ? `CLOUDFLARE_${code}` : "CLOUDFLARE_REQUEST_FAILED",
      });
    }
    return payload.result;
  } catch (error) {
    if (error.code && /^CLOUDFLARE_/.test(error.code)) throw error;
    throw Object.assign(new Error("Cloudflare could not be reached."), {
      status: 503,
      code: error.name === "AbortError" ? "CLOUDFLARE_TIMEOUT" : "CLOUDFLARE_UNAVAILABLE",
    });
  } finally {
    clearTimeout(timer);
  }
};

const getCloudflareHostname = async (hostname) => {
  const { zoneId } = getCloudflareConfig();
  const params = new URLSearchParams({ "hostname.exact": normalizeHostname(hostname), per_page: "100" });
  const results = await cloudflareRequest(`/zones/${encodeURIComponent(zoneId)}/custom_hostnames?${params}`);
  return Array.isArray(results) ? results.find((entry) => normalizeHostname(entry.hostname) === normalizeHostname(hostname)) || null : null;
};

const ensureCloudflareCustomHostname = async (hostname) => {
  const { zoneId, saasTarget } = getCloudflareConfig();
  const existing = await getCloudflareHostname(hostname);
  if (existing) return { id: existing.id, status: existing.status, sslStatus: existing.ssl?.status, saasTarget };
  const result = await cloudflareRequest(`/zones/${encodeURIComponent(zoneId)}/custom_hostnames`, {
    method: "POST",
    body: { hostname: normalizeHostname(hostname), ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } },
  });
  return { id: result.id, status: result.status, sslStatus: result.ssl?.status, saasTarget };
};

const getCloudflareCustomHostnameStatus = async (hostname, knownId, { completeValidation = false } = {}) => {
  const { zoneId } = getCloudflareConfig();
  let record;
  if (knownId) {
    record = await cloudflareRequest(`/zones/${encodeURIComponent(zoneId)}/custom_hostnames/${encodeURIComponent(knownId)}`);
  } else {
    record = await getCloudflareHostname(hostname);
  }
  if (record && completeValidation && record.status !== "active" && record.ssl?.status !== "active") {
    record = await cloudflareRequest(`/zones/${encodeURIComponent(zoneId)}/custom_hostnames/${encodeURIComponent(record.id)}`, {
      method: "PATCH",
      body: { hostname: normalizeHostname(hostname), ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } },
    });
  }
  return {
    configured: Boolean(record),
    active: record?.status === "active" && record?.ssl?.status === "active",
    status: record?.status || "missing",
    sslStatus: record?.ssl?.status || "missing",
    id: record?.id || null,
  };
};

const ensureSubdomainRecord = async (hostname) => {
  const normalized = normalizeHostname(hostname);
  if (!HOSTNAME_PATTERN.test(normalized)) {
    throw Object.assign(new Error("A valid hostname is required."), { status: 400, code: "INVALID_HOSTNAME" });
  }
  const baseDomain = normalizeHostname(process.env.BASE_DOMAIN);
  if (!baseDomain || !normalized.endsWith(`.${baseDomain}`)) {
    throw Object.assign(new Error("A platform gym subdomain must use BASE_DOMAIN."), { status: 400, code: "INVALID_PLATFORM_SUBDOMAIN" });
  }
  return { hostname: normalized, status: "pending_verification", configured: false, message: "Configure the Cloudflare wildcard DNS record, Worker route, and certificate before verifying this subdomain." };
};

module.exports = {
  HOSTNAME_PATTERN,
  ensureCloudflareCustomHostname,
  ensureSubdomainRecord,
  getCloudflareCustomHostnameStatus,
  getCloudflareHostname,
  getCloudflareConfig,
  normalizeHostname,
};
