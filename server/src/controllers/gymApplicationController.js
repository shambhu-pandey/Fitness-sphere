const crypto = require("node:crypto");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { gymApplicationSchema, applicationReviewSchema, provisionApplicationSchema, directGymOwnerSchema, acceptInvitationSchema } = require("../validators/gymApplicationValidator");
const { acceptOwnerInvitation, inspectOwnerInvitation, issueOwnerInvitation, provisionApprovedApplication, registerGymOwner } = require("../services/gymProvisioningService");
const emailService = require("../services/emailService");
const { createDownloadUrl, deleteObject, putObject } = require("../services/fileStorage");
const { validateUpload } = require("../utils/validateUpload");
const { createApplicationMediaKey } = require("../utils/storageKeys");
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");

const submitGymApplication = async (req, res, next) => {
  try {
    const parsed = gymApplicationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Check the application details and try again.", errors: parsed.error.flatten().fieldErrors });
    const uploadToken = crypto.randomBytes(32).toString("base64url");
    let result;
    try {
      result = await prisma.$transaction(async (tx) => {
        const duplicate = await tx.gymApplication.findFirst({
          where: { ownerEmail: parsed.data.ownerEmail, status: { in: ["submitted", "under_review", "changes_requested", "approved"] } },
          select: { id: true, status: true },
        });
        if (duplicate) return { duplicate: true };
        const application = await tx.gymApplication.create({
          data: { id: generateObjectId(), ...parsed.data, mediaUploadTokenHash: digest(uploadToken), mediaUploadTokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
          select: { id: true, gymName: true, status: true, createdAt: true },
        });
        return { application, duplicate: false };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error.code === "P2034") return res.status(409).json({ success: false, code: "APPLICATION_SUBMISSION_CONFLICT", message: "Another application with this owner email was submitted at the same time. Refresh to check its status." });
      throw error;
    }
    if (result.duplicate) return res.status(409).json({ success: false, code: "APPLICATION_ALREADY_EXISTS", message: "An application for this owner email is already being reviewed or has been approved." });
    const application = result.application;
    return res.status(201).json({ success: true, application, mediaUploadToken: uploadToken, message: "Application received. The Fitness Sphere team will review it." });
  } catch (error) { return next(error); }
};

const uploadApplicationMedia = async (req, res, next) => {
  let key;
  let committed = false;
  try {
    const { id, kind } = req.params;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(404).json({ success: false, message: "Application not found." });
    if (!["logo", "cover", "gallery"].includes(kind)) return res.status(404).json({ success: false, message: "Application image type not found." });
    const token = String(req.headers["x-application-upload-token"] || "");
    if (token.length < 40 || token.length > 100) return res.status(401).json({ success: false, message: "Application upload authorization is required." });
    const application = await prisma.gymApplication.findUnique({ where: { id }, select: { id: true, status: true, websiteDetails: true, mediaUploadTokenHash: true, mediaUploadTokenExpiresAt: true } });
    const actual = Buffer.from(digest(token));
    const expected = application?.mediaUploadTokenHash ? Buffer.from(application.mediaUploadTokenHash) : Buffer.alloc(actual.length);
    const tokenMatches = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    if (!application || !tokenMatches || !application.mediaUploadTokenExpiresAt || application.mediaUploadTokenExpiresAt <= new Date()) return res.status(401).json({ success: false, message: "Application upload authorization is invalid or expired." });
    if (!["submitted", "under_review", "changes_requested"].includes(application.status)) return res.status(409).json({ success: false, message: "Application media can no longer be changed." });
    if (!req.file) return res.status(400).json({ success: false, message: "Choose an image to upload." });
    const fileInfo = await validateUpload(req.file, kind === "logo" ? "logos" : "gallery");
    const details = application.websiteDetails && typeof application.websiteDetails === "object" ? application.websiteDetails : {};
    const media = details.media && typeof details.media === "object" ? { ...details.media } : {};
    const oldKeys = [];
    if (kind === "gallery") {
      const gallery = Array.isArray(media.gallery) ? media.gallery : [];
      if (gallery.length >= 20) return res.status(400).json({ success: false, message: "An application can include up to 20 gallery images." });
    } else if (typeof media[`${kind}Key`] === "string") oldKeys.push(media[`${kind}Key`]);
    key = createApplicationMediaKey({ applicationId: id, kind, extension: fileInfo.extension });
    await putObject({ key, body: req.file.buffer, contentType: fileInfo.contentType });
    const alt = typeof req.body.alt === "string" ? req.body.alt.trim().slice(0, 160) : "";
    const asset = { key, alt, contentType: fileInfo.contentType, size: req.file.size, uploadedAt: new Date().toISOString() };
    const signed = await createDownloadUrl(key, fileInfo.contentType);
    if (kind === "gallery") media.gallery = [...(media.gallery || []), asset];
    else media[`${kind}Key`] = key;
    const updated = await prisma.gymApplication.updateMany({ where: { id, mediaUploadTokenHash: digest(token), status: { in: ["submitted", "under_review", "changes_requested"] } }, data: { websiteDetails: { ...details, media } } });
    if (!updated.count) throw Object.assign(new Error("Application is no longer available for media updates."), { status: 409, code: "APPLICATION_MEDIA_LOCKED" });
    committed = true;
    for (const oldKey of oldKeys) await deleteObject(oldKey).catch(() => {});
    return res.status(201).json({ success: true, asset: { kind, alt, url: signed.url, expiresInSeconds: signed.expiresIn } });
  } catch (error) {
    if (key && !committed) await deleteObject(key).catch(() => {});
    return next(error);
  }
};

const getApplicationMedia = async (req, res, next) => {
  try {
    const application = await prisma.gymApplication.findUnique({ where: { id: req.params.id }, select: { id: true, status: true, websiteDetails: true, mediaTransferStatus: true, gym: { select: { id: true, logo: true, websiteSettings: true } } } });
    if (!application) return res.status(404).json({ success: false, message: "Gym application not found." });
    if (application.gym && application.mediaTransferStatus === "complete") {
      const media = application.gym.websiteSettings?.media || {};
      const assets = [application.gym.logo ? { kind: "logo", key: application.gym.logo } : null, media.cover?.key ? { kind: "cover", key: media.cover.key } : null, ...(media.gallery || []).map((asset) => ({ kind: "gallery", key: asset.key }))].filter(Boolean);
      const signed = await Promise.all(assets.map(async (asset) => ({ kind: asset.kind, url: (await createDownloadUrl(asset.key)).url })));
      return res.json({ success: true, media: signed, transferStatus: application.mediaTransferStatus });
    }
    const media = application.websiteDetails?.media || {};
    const entries = [
      media.logoKey ? { kind: "logo", key: media.logoKey } : null,
      media.coverKey ? { kind: "cover", key: media.coverKey } : null,
      ...(media.gallery || []).map((asset) => ({ kind: "gallery", key: asset.key })),
    ].filter((asset) => asset?.key?.startsWith(`applications/${application.id}/`));
    const signed = await Promise.all(entries.map(async (asset) => ({ kind: asset.kind, url: (await createDownloadUrl(asset.key)).url })));
    return res.json({ success: true, media: signed, transferStatus: application.mediaTransferStatus });
  } catch (error) { return next(error); }
};

const listGymApplications = async (req, res, next) => {
  try {
    const status = req.query.status;
    const allowed = ["submitted", "under_review", "changes_requested", "approved", "rejected"];
    if (status && !allowed.includes(status)) return res.status(400).json({ success: false, message: "Invalid application status." });
    const applications = await prisma.gymApplication.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, gymName: true, legalName: true, description: true, email: true, phone: true,
        ownerName: true, ownerEmail: true, ownerPhone: true, address: true, websiteDetails: true,
        status: true, internalNotes: true, reviewMessage: true, reviewedBy: true, reviewedAt: true,
        provisioningStatus: true, provisioningError: true, provisioningStartedAt: true, provisionedAt: true,
        provisionedBy: true, mediaTransferStatus: true, mediaTransferError: true, createdAt: true, updatedAt: true,
        gym: { select: {
          id: true, gymName: true, slug: true, logo: true, websiteSettings: true,
          users: { where: { role: "GYM_OWNER" }, select: { id: true, name: true, email: true, status: true }, take: 1 },
          domains: { where: { isPrimary: true }, select: { hostname: true, status: true, verifiedAt: true, activatedAt: true }, take: 1 },
          invitations: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, email: true, status: true, expiresAt: true, acceptedAt: true } },
          saasSubscription: { include: { plan: { select: { code: true, name: true } } } },
        } },
      },
    });
    return res.json({ success: true, applications });
  } catch (error) { return next(error); }
};

const reviewGymApplication = async (req, res, next) => {
  try {
    const parsed = applicationReviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid review update." });
    const existing = await prisma.gymApplication.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ success: false, message: "Gym application not found." });
    if (existing.provisioningStatus === "provisioned" && parsed.data.status !== "approved") return res.status(409).json({ success: false, message: "A provisioned application cannot be moved back to an unapproved state." });
    const application = await prisma.$transaction(async (tx) => {
      const reviewed = await tx.gymApplication.update({
        where: { id: req.params.id },
        data: { ...parsed.data, reviewedBy: req.platformAdmin.id, reviewedAt: new Date() },
        select: { id: true, status: true, reviewedBy: true, reviewedAt: true, internalNotes: true, reviewMessage: true, provisioningStatus: true },
      });
      await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId: req.platformAdmin.id, action: `gymApplication.review.${parsed.data.status}`,
        entityType: "gymApplication", entityId: reviewed.id, metadata: { from: existing.status, to: reviewed.status },
      } });
      return reviewed;
    });
    return res.json({ success: true, application });
  } catch (error) { return next(error); }
};

const provisionGymApplication = async (req, res, next) => {
  try {
    const parsed = provisionApplicationSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ success: false, message: "Choose a valid SaaS plan." });
    await emailService.sendEmailSetupTest(req.platformAdmin.email);
    const result = await provisionApprovedApplication({ applicationId: req.params.id, planCode: parsed.data.planCode, platformAdminId: req.platformAdmin.id });
    if (!result.alreadyProvisioned && result.invitationDelivery !== "sent") {
      return res.status(502).json({ success: false, code: "OWNER_INVITATION_DELIVERY_FAILED", message: "The gym workspace was created, but its owner account remains inactive because the invitation email was not accepted. Retry the invitation from Gym Applications." });
    }
    return res.status(result.alreadyProvisioned ? 200 : 201).json({
      success: true,
      application: result.application,
      invitationDelivery: result.invitationDelivery,
      ...(result.invitationUrl ? { invitationUrl: result.invitationUrl } : {}),
      ...(result.deliveryError ? { deliveryError: result.deliveryError } : {}),
      alreadyProvisioned: result.alreadyProvisioned,
    });
  } catch (error) { return next(error); }
};

const registerPlatformGymOwner = async (req, res, next) => {
  try {
    const parsed = directGymOwnerSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Check the gym, owner, address, and SaaS plan details.",
        errors: parsed.error.flatten().fieldErrors,
      });
    }
    const { planCode, ...applicationData } = parsed.data;
    await emailService.sendEmailSetupTest(req.platformAdmin.email);
    const result = await registerGymOwner({ applicationData, planCode, platformAdminId: req.platformAdmin.id });
    if (result.invitationDelivery !== "sent") {
      return res.status(502).json({ success: false, code: "OWNER_INVITATION_DELIVERY_FAILED", message: "The gym workspace was created, but its owner account remains inactive because the invitation email was not accepted. Retry the invitation from Gym Applications." });
    }
    return res.status(201).json({
      success: true,
      message: "Gym owner registered. The owner must set a password using the invitation link.",
      application: result.application,
      invitationDelivery: result.invitationDelivery,
      ...(result.invitationUrl ? { invitationUrl: result.invitationUrl } : {}),
      ...(result.deliveryError ? { deliveryError: result.deliveryError } : {}),
    });
  } catch (error) { return next(error); }
};

const resendOwnerInvitation = async (req, res, next) => {
  try {
    const result = await issueOwnerInvitation(req.params.id, req.platformAdmin.id);
    return res.json({ success: true, invitationDelivery: result.delivery, ...(result.invitationUrl ? { invitationUrl: result.invitationUrl } : {}), ...(result.deliveryError ? { deliveryError: result.deliveryError } : {}) });
  } catch (error) { return next(error); }
};

const acceptGymOwnerInvitation = async (req, res, next) => {
  try {
    const parsed = acceptInvitationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid invitation token and a password of at least 10 characters." });
    const result = await acceptOwnerInvitation(parsed.data);
    return res.json({ success: true, message: "Password set. You can now sign in to your gym.", gymSlug: result.gymSlug });
  } catch (error) { return next(error); }
};

const inspectGymOwnerInvitation = async (req, res, next) => {
  try {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    if (!token || token.length > 256) return res.status(400).json({ success: false, message: "Invitation is invalid or expired." });
    const invitation = await inspectOwnerInvitation(token);
    return res.json({ success: true, invitation });
  } catch (error) { return next(error); }
};

module.exports = { submitGymApplication, uploadApplicationMedia, getApplicationMedia, listGymApplications, reviewGymApplication, provisionGymApplication, registerPlatformGymOwner, resendOwnerInvitation, acceptGymOwnerInvitation, inspectGymOwnerInvitation };
