const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { ensureCloudflareCustomHostname, HOSTNAME_PATTERN, normalizeHostname } = require("../services/domainProvisioningService");
const { verifyWebsiteDeployment } = require("../services/websiteDeploymentVerification");

const isPlatformSubdomain = (hostname) => {
  const baseDomain = normalizeHostname(process.env.BASE_DOMAIN);
  return Boolean(baseDomain && hostname.endsWith(`.${baseDomain}`));
};

const registerCustomDomain = async (req, res, next) => {
  try {
    const hostname = normalizeHostname(req.body?.hostname);
    if (!HOSTNAME_PATTERN.test(hostname) || hostname.includes("..")) {
      return res.status(400).json({ success: false, code: "INVALID_HOSTNAME", message: "Enter a valid fully qualified domain name." });
    }
    if (isPlatformSubdomain(hostname)) {
      return res.status(400).json({ success: false, code: "PLATFORM_DOMAIN_MANAGED", message: "Platform gym subdomains are provisioned from the reserved hostname." });
    }
    const existing = await prisma.gymDomain.findUnique({ where: { hostname }, select: { id: true, gymId: true } });
    if (existing) return res.status(409).json({ success: false, code: "DOMAIN_ALREADY_REGISTERED", message: existing.gymId === req.gym.id ? "This hostname is already registered to this gym." : "This hostname is already connected to another gym." });

    const cloudflare = await ensureCloudflareCustomHostname(hostname);
    const domainId = generateObjectId();
    const domain = await prisma.$transaction(async (tx) => {
      const created = await tx.gymDomain.create({ data: {
        id: domainId,
        gymId: req.gym.id,
        hostname,
        isPrimary: false,
        status: "pending_verification",
        cloudflareHostnameId: cloudflare.id,
      } });
      await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId: req.platformAdmin.id,
        action: "gym.domain.registered", entityType: "gymDomain", entityId: created.id,
        metadata: { gymId: req.gym.id, hostname, cloudflareHostnameId: cloudflare.id },
      } });
      return created;
    });
    return res.status(201).json({
      success: true,
      domain,
      dns: { type: "CNAME", name: hostname, target: cloudflare.saasTarget },
      message: "Domain registration is pending. Configure the CNAME, wait for Cloudflare hostname and SSL activation, then run verification.",
    });
  } catch (error) { return next(error); }
};

const verifyGymDomain = async (req, res, next) => {
  try {
    const domain = await prisma.gymDomain.findFirst({ where: { id: req.params.domainId, gymId: req.gym.id }, select: {
      id: true, gymId: true, hostname: true, isPrimary: true, status: true, verifiedAt: true, activatedAt: true,
      cloudflareHostnameId: true,
    } });
    if (!domain) return res.status(404).json({ success: false, code: "DOMAIN_NOT_FOUND", message: "This domain is not registered to the selected gym." });
    if (!isPlatformSubdomain(domain.hostname) && !domain.cloudflareHostnameId) {
      return res.status(409).json({ success: false, code: "DOMAIN_PROVIDER_MISSING", message: "This custom domain has not completed Cloudflare hostname setup." });
    }

    const deployment = await verifyWebsiteDeployment({
      hostname: domain.hostname,
      expectedSlug: req.gym.slug,
      cloudflareHostnameId: isPlatformSubdomain(domain.hostname) ? null : domain.cloudflareHostnameId,
    });
    const now = new Date();
    const status = deployment.live ? "active" : deployment.dns && deployment.https && !deployment.correctGymContent ? "failed" : "pending_verification";
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.gymDomain.update({ where: { id: domain.id }, data: {
        status,
        dnsVerifiedAt: deployment.dns ? now : null,
        httpsVerifiedAt: deployment.https ? now : null,
        verifiedAt: deployment.live ? now : null,
        activatedAt: deployment.live ? now : null,
        verificationError: deployment.error ? deployment.error.slice(0, 500) : null,
      }, select: { id: true, hostname: true, status: true, dnsVerifiedAt: true, httpsVerifiedAt: true, verifiedAt: true, activatedAt: true, verificationError: true } });
      await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId: req.platformAdmin.id,
        action: deployment.live ? "gym.domain.activated" : "gym.domain.verification_failed",
        entityType: "gymDomain", entityId: domain.id,
        metadata: { gymId: req.gym.id, hostname: domain.hostname, dns: deployment.dns, https: deployment.https, correctGymContent: deployment.correctGymContent },
      } });
      return result;
    });
    return res.json({ success: true, live: deployment.live, domain: updated, deployment });
  } catch (error) { return next(error); }
};

module.exports = { registerCustomDomain, verifyGymDomain };
