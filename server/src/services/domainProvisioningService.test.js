const assert = require("node:assert/strict");
const test = require("node:test");
const { ensureCloudflareCustomHostname, ensureSubdomainRecord, normalizeHostname } = require("./domainProvisioningService");

test("hostname normalization strips a final dot and uses lowercase", () => {
  assert.equal(normalizeHostname(" Gym.Example.COM. "), "gym.example.com");
});

test("custom domain registration fails closed when Cloudflare SaaS is not configured", async (t) => {
  const names = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_TARGET"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  t.after(() => Object.entries(previous).forEach(([name, value]) => value === undefined ? delete process.env[name] : process.env[name] = value));
  await assert.rejects(ensureCloudflareCustomHostname("www.example.org"), { status: 503, code: "CLOUDFLARE_NOT_CONFIGURED" });
});

test("platform subdomain provisioning remains pending until wildcard DNS, TLS and tenant checks pass", async (t) => {
  const previous = process.env.BASE_DOMAIN;
  process.env.BASE_DOMAIN = "example.test";
  t.after(() => previous === undefined ? delete process.env.BASE_DOMAIN : process.env.BASE_DOMAIN = previous);
  const result = await ensureSubdomainRecord("powerfitness.example.test");
  assert.equal(result.status, "pending_verification");
  assert.equal(result.configured, false);
  await assert.rejects(ensureSubdomainRecord("bad host"), { code: "INVALID_HOSTNAME" });
});
