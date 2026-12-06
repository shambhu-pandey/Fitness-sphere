const dns = require("node:dns/promises");
const net = require("node:net");
const https = require("node:https");
const { createDomainVerificationToken } = require("../utils/domainVerificationToken");
const { getCloudflareCustomHostnameStatus } = require("./domainProvisioningService");

const nonPublicNetworks = new net.BlockList();
[
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
].forEach(([address, prefix]) => nonPublicNetworks.addSubnet(address, prefix, "ipv4"));
[
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001::", 23], ["2001:db8::", 32], ["2002::", 16],
].forEach(([address, prefix]) => nonPublicNetworks.addSubnet(address, prefix, "ipv6"));

const isPublicAddress = (address) => {
  const family = net.isIP(address);
  if (family === 6 && address.toLowerCase().startsWith("::ffff:")) return isPublicAddress(address.slice(7));
  return (family === 4 || family === 6) && !nonPublicNetworks.check(address, family === 4 ? "ipv4" : "ipv6");
};

const requestGymIdentity = ({ hostname, records, timeoutMs, token }) => new Promise((resolve, reject) => {
  const url = new URL("/api/v1/public/gym", `https://${hostname}`);
  const request = https.request(url, {
    method: "GET",
    servername: hostname,
    rejectUnauthorized: true,
    timeout: timeoutMs,
    headers: { accept: "application/json", "x-fs-domain-verification": token },
    lookup: (_requestedHost, options, callback) => {
      const matching = records.filter((record) => !options?.family || record.family === options.family);
      if (options?.all) return callback(null, matching);
      const record = matching[0] || records[0];
      return callback(null, record.address, record.family);
    },
  }, (response) => {
    const chunks = [];
    let length = 0;
    response.on("data", (chunk) => {
      length += chunk.length;
      if (length > 32768) {
        request.destroy(new Error("Domain verification response exceeded its size limit."));
        return;
      }
      chunks.push(chunk);
    });
    response.on("end", () => {
      const status = response.statusCode || 0;
      if (status < 200 || status >= 300) return resolve({ status, payload: null });
      try { return resolve({ status, payload: JSON.parse(Buffer.concat(chunks).toString("utf8")) }); }
      catch { return resolve({ status, payload: null }); }
    });
    response.on("error", reject);
  });
  request.on("timeout", () => request.destroy(Object.assign(new Error("HTTPS request timed out."), { name: "AbortError" })));
  request.on("error", reject);
  request.end();
});

const verifyWebsiteDeployment = async ({ hostname, expectedSlug, cloudflareHostnameId = null, timeoutMs = 5000 }) => {
  const result = { dns: false, https: false, correctGymContent: false, live: false, error: "Domain mapping is not active and verified." };
  if (!hostname || !expectedSlug) return result;

  const normalizedHostname = String(hostname).trim().toLowerCase().replace(/\.$/, "");
  let records;
  try {
    records = await dns.lookup(normalizedHostname, { all: true, verbatim: true });
    result.dns = records.length > 0 && records.every((record) => isPublicAddress(record.address));
    if (!result.dns) {
      result.error = records.length ? "The domain resolves to a non-public address." : "The domain has no public DNS records.";
      return result;
    }
  } catch {
    result.error = "Public DNS verification failed.";
    return result;
  }

  if (cloudflareHostnameId) {
    try {
      const provider = await getCloudflareCustomHostnameStatus(normalizedHostname, cloudflareHostnameId, { completeValidation: true });
      if (!provider.active) {
        result.error = `Cloudflare hostname or SSL is not active (hostname: ${provider.status}, SSL: ${provider.sslStatus}).`;
        return result;
      }
    } catch {
      result.error = "Cloudflare custom-hostname verification is unavailable.";
      return result;
    }
  }

  try {
    const response = await requestGymIdentity({
      hostname: normalizedHostname,
      records,
      timeoutMs,
      token: createDomainVerificationToken(normalizedHostname, expectedSlug),
    });
    result.https = response.status >= 200 && response.status < 300;
    if (!result.https) {
      result.error = "HTTPS verification did not return a successful response from the exact domain.";
      return result;
    }
    result.correctGymContent = response.payload?.success === true && response.payload?.gym?.slug === expectedSlug;
    result.live = result.dns && result.https && result.correctGymContent;
    result.error = result.live ? null : "The domain did not return the expected gym's published website.";
    return result;
  } catch (error) {
    result.error = error.name === "AbortError" ? "HTTPS verification timed out." : "DNS or HTTPS verification failed.";
    return result;
  }
};

module.exports = { isPublicAddress, requestGymIdentity, verifyWebsiteDeployment };
