const crypto = require("node:crypto");
const { prisma } = require("../config/prisma");
const fileStorage = require("../services/fileStorage");
const { validateUpload } = require("../utils/validateUpload");
const { createGymMediaKey, GYM_MEDIA_KINDS, isGymMediaKey } = require("../utils/storageKeys");
const { updateWebsiteContentSchema, updateWebsiteProfileSchema, updateWebsiteSettingsSchema } = require("../validators/gymWebsiteValidator");
const { cloneMedia, cloneSettings, ensureIds, getWebsiteDraft, mediaKeys, preparePublishedWebsite } = require("../services/gymWebsiteDraft");
const { verifyWebsiteDeployment } = require("../services/websiteDeploymentVerification");
const generateObjectId = require("../utils/generateObjectId");

const publicAssetShape = (asset) => ({
  id: asset.id, alt: asset.alt || "", caption: asset.caption || "", url: asset.url || null,
  displayOrder: asset.displayOrder ?? 0,
});
const signAsset = async (asset, gymId, kind) => {
  if (!asset?.key || !isGymMediaKey({ key: asset.key, gymId, kind })) return null;
  const signed = await fileStorage.createDownloadUrl(asset.key, asset.contentType);
  return { ...publicAssetShape(asset), url: signed.url, expiresInSeconds: signed.expiresIn };
};

const signMedia = async (settings, gym, only = null) => {
  const media = cloneMedia(settings);
  const result = { logo: null, favicon: null, cover: null, gallery: [], facilities: [], trainers: [] };
  const logo = media.logo?.key ? media.logo : (gym.logo ? { key: gym.logo } : null);
  if ((!only || only === "logo") && logo?.key) {
    const validNew = isGymMediaKey({ key: logo.key, gymId: gym.id, kind: "logo" });
    const validLegacy = typeof logo.key === "string" && logo.key.startsWith(`gyms/${gym.id}/logos/`);
    if (validNew || validLegacy) result.logo = { ...publicAssetShape(logo), url: (await fileStorage.createDownloadUrl(logo.key, logo.contentType)).url };
  }
  if ((!only || only === "favicon") && media.favicon?.key) result.favicon = await signAsset(media.favicon, gym.id, "favicon");
  const tasks = [];
  for (const kind of ["cover", "gallery", "facility", "trainer"]) {
    const prop = kind === "facility" ? "facilities" : kind === "trainer" ? "trainers" : kind;
    if (only && only !== prop) continue;
    const values = kind === "cover" ? [media.cover].filter(Boolean) : media[prop];
    const sorted = [...values].filter((asset) => asset?.isActive !== false).sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
    tasks.push(Promise.all(sorted.map((asset) => signAsset(asset, gym.id, kind))).then((signed) => {
      const valid = signed.filter(Boolean);
      if (kind === "cover") result.cover = valid[0] || null;
      else result[prop] = valid;
    }));
  }
  await Promise.all(tasks);
  return result;
};

const loadGym = (gymId) => prisma.gym.findUnique({ where: { id: gymId }, select: {
  id: true, gymName: true, slug: true, email: true, phone: true, address: true, logo: true,
  websiteSettings: true, websiteDraft: true, websitePublishedAt: true,
  domains: { select: { id: true, hostname: true, status: true, dnsVerifiedAt: true, httpsVerifiedAt: true, verifiedAt: true, activatedAt: true, verificationError: true, isPrimary: true }, orderBy: { isPrimary: "desc" } },
} });

const publicKeys = (gym) => new Set([...mediaKeys(gym.websiteSettings), gym.logo].filter(Boolean));
const cleanupUnreferenced = async (keys, keep) => {
  for (const key of new Set(keys)) if (!keep.has(key)) await fileStorage.deleteObject(key).catch(() => {});
};
const invalid = (res, parsed, message) => res.status(400).json({
  success: false, message, errors: parsed.error.flatten().fieldErrors,
});

const getGymWebsiteSettings = async (req, res, next) => {
  try {
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const signGym = { ...gym, logo: draft.settings.media.logo?.key || gym.logo };
    draft.settings.media = await signMedia(draft.settings, signGym);
    return res.json({
      success: true, slug: gym.slug, gym: { ...draft.profile, slug: gym.slug }, profile: draft.profile, settings: draft.settings,
      facilities: draft.facilities, trainers: draft.trainers,
      draftStatus: { hasUnpublishedChanges: Boolean(gym.websiteDraft), publishedAt: gym.websitePublishedAt },
      domains: gym.domains,
    });
  } catch (error) { return next(error); }
};

const getOwnerPublicWebsiteLink = async (req, res, next) => {
  try {
    const gym = await prisma.gym.findUnique({ where: { id: req.gym.id }, select: { slug: true, websitePublishedAt: true } });
    const domain = await prisma.gymDomain.findFirst({
      where: { gymId: req.gym.id, isPrimary: true },
      select: { hostname: true, status: true, verifiedAt: true, activatedAt: true },
    });
    const mappingVerified = Boolean(gym?.websitePublishedAt && domain && domain.status === "active" && domain.verifiedAt && domain.activatedAt);
    const deployment = mappingVerified ? await verifyWebsiteDeployment({ hostname: domain.hostname, expectedSlug: gym.slug }) : { dns: false, https: false, correctGymContent: false, live: false, error: "The site must be published and its domain mapping must be active and verified." };
    const available = deployment.live;
    return res.json({
      success: true,
      publicUrl: available ? `https://${domain.hostname}` : null,
      domain: domain ? { hostname: domain.hostname, status: domain.status, verifiedAt: domain.verifiedAt, activatedAt: domain.activatedAt } : null,
      deployment,
      message: available ? "Your public website is live and serving your gym content." : "Your public website is not live yet. DNS, HTTPS, and gym content must all verify successfully.",
    });
  } catch (error) { return next(error); }
};

const updateGymWebsiteSettings = async (req, res, next) => {
  try {
    const parsed = updateWebsiteSettingsSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Review the website settings and try again.");
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const patch = { ...parsed.data };
    if (Array.isArray(patch.facilities)) draft.facilities = ensureIds(patch.facilities.map((name, index) => typeof name === "string" ? { name, displayOrder: index, isActive: true } : name));
    if (Array.isArray(patch.trainers)) draft.trainers = ensureIds(patch.trainers.map((name, index) => typeof name === "string" ? { name, displayOrder: index, isActive: true } : name));
    delete patch.facilities;
    delete patch.trainers;
    draft.settings = { ...draft.settings, ...patch };
    await prisma.gym.updateMany({ where: { id: gym.id }, data: { websiteDraft: draft } });
    return res.json({ success: true, settings: draft.settings, draftStatus: { hasUnpublishedChanges: true, publishedAt: gym.websitePublishedAt } });
  } catch (error) { return next(error); }
};

const updateGymProfile = async (req, res, next) => {
  try {
    const parsed = updateWebsiteProfileSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Review the gym profile and try again.");
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    draft.profile = { ...draft.profile, ...parsed.data, ...(parsed.data.address ? { address: { ...draft.profile.address, ...parsed.data.address } } : {}) };
    await prisma.gym.updateMany({ where: { id: gym.id }, data: { websiteDraft: draft } });
    return res.json({ success: true, profile: draft.profile, draftStatus: { hasUnpublishedChanges: true, publishedAt: gym.websitePublishedAt } });
  } catch (error) { return next(error); }
};

const updateWebsiteContent = async (req, res, next) => {
  try {
    const parsed = updateWebsiteContentSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Review the public website content and try again.");
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    if (parsed.data.facilities) draft.facilities = ensureIds(parsed.data.facilities);
    if (parsed.data.trainers) draft.trainers = ensureIds(parsed.data.trainers);
    if (parsed.data.gallery) {
      const existing = new Map(draft.settings.media.gallery.map((asset) => [asset.id, asset]));
      for (const item of parsed.data.gallery) {
        if (!existing.has(item.id)) return res.status(404).json({ success: false, message: "One or more gallery images were not found in this gym." });
      }
      draft.settings.media.gallery = draft.settings.media.gallery.map((asset) => {
        const item = parsed.data.gallery.find((candidate) => candidate.id === asset.id);
        return item ? { ...asset, caption: item.caption, alt: item.alt, displayOrder: item.displayOrder, isActive: item.isActive } : asset;
      });
    }
    await prisma.gym.updateMany({ where: { id: gym.id }, data: { websiteDraft: draft } });
    return res.json({ success: true, facilities: draft.facilities, trainers: draft.trainers, gallery: draft.settings.media.gallery });
  } catch (error) { return next(error); }
};

const publishGymWebsite = async (req, res, next) => {
  try {
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const previousDraftKeys = mediaKeys(draft.settings);
    const settings = preparePublishedWebsite(draft, gym.websiteSettings);
    const logoKey = settings.media.logo?.key || "";
    const updated = await prisma.$transaction(async (tx) => {
      const published = await tx.gym.update({
        where: { id: gym.id },
        data: {
          gymName: draft.profile.gymName.trim(), email: draft.profile.email.trim() || null,
          phone: draft.profile.phone.trim() || null, address: draft.profile.address,
          logo: logoKey, websiteSettings: settings, websiteDraft: null, websitePublishedAt: new Date(),
        },
        select: { id: true, gymName: true, websitePublishedAt: true },
      });
      if (req.platformAdmin) await tx.platformAuditLog.create({ data: {
        id: generateObjectId(), platformAdminId: req.platformAdmin.id, action: "gym.website.published",
        entityType: "gym", entityId: gym.id, metadata: { gymName: published.gymName, slug: gym.slug },
      } });
      return published;
    });
    await cleanupUnreferenced([...mediaKeys(gym.websiteSettings), gym.logo, ...previousDraftKeys].filter(Boolean), new Set([...mediaKeys(settings), logoKey].filter(Boolean)));
    return res.json({ success: true, publishedAt: updated.websitePublishedAt, gym: { id: updated.id, name: updated.gymName }, message: "Website changes are now published." });
  } catch (error) { return next(error); }
};

const uploadGymMedia = async (req, res, next) => {
  const uploadedKeys = [];
  let committed = false;
  try {
    const { kind } = req.params;
    if (!GYM_MEDIA_KINDS.includes(kind)) return res.status(404).json({ success: false, message: "Media type not found." });
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) return res.status(400).json({ success: false, message: "Choose at least one image." });
    if (!["gallery"].includes(kind) && files.length !== 1) return res.status(400).json({ success: false, message: "Upload one image for this media type." });
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const media = cloneMedia(draft.settings);
    const created = [];
    const alt = typeof req.body.alt === "string" ? req.body.alt.trim().slice(0, 160) : "";
    for (const file of files) {
      const info = await validateUpload(file, ["logo", "favicon"].includes(kind) ? "logos" : "gallery");
      const key = createGymMediaKey({ gymId: gym.id, kind, extension: info.extension });
      await fileStorage.putObject({ key, body: file.buffer, contentType: info.contentType });
      uploadedKeys.push(key);
      created.push({ id: crypto.randomUUID(), key, alt, contentType: info.contentType, size: file.size, uploadedAt: new Date().toISOString(), isActive: true, displayOrder: 0 });
    }
    const prop = kind === "facility" ? "facilities" : kind === "trainer" ? "trainers" : kind;
    if (["logo", "favicon", "cover"].includes(kind)) media[kind] = created[0];
    else {
      if (media[prop].length + created.length > 50) throw Object.assign(new Error("A gym can have at most 50 images in this collection."), { status: 400, code: "MEDIA_LIMIT_REACHED" });
      media[prop] = [...media[prop], ...created.map((asset, index) => ({ ...asset, displayOrder: media[prop].length + index }))];
    }
    draft.settings.media = media;
    const update = await prisma.gym.updateMany({ where: { id: gym.id }, data: { websiteDraft: draft } });
    if (update.count !== 1) throw Object.assign(new Error("Gym not found."), { status: 404 });
    committed = true;
    const assets = await Promise.all(created.map(async (asset) => ({ ...publicAssetShape(asset), url: (await fileStorage.createDownloadUrl(asset.key, asset.contentType)).url })));
    return res.status(201).json({ success: true, assets, message: `${kind} image${assets.length === 1 ? "" : "s"} added to the website draft.` });
  } catch (error) {
    if (!committed) await Promise.all(uploadedKeys.map((key) => fileStorage.deleteObject(key).catch(() => {})));
    return next(error);
  }
};

const deleteGymMedia = async (req, res, next) => {
  try {
    const { kind, assetId } = req.params;
    if (!GYM_MEDIA_KINDS.includes(kind)) return res.status(404).json({ success: false, message: "Media type not found." });
    const gym = await loadGym(req.gym.id);
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const media = cloneMedia(draft.settings);
    const prop = kind === "facility" ? "facilities" : kind === "trainer" ? "trainers" : kind;
    const list = ["logo", "favicon", "cover"].includes(kind) ? [media[kind]].filter(Boolean) : media[prop];
    const target = list.find((item) => item?.id === assetId);
    if (!target || !isGymMediaKey({ key: target.key, gymId: gym.id, kind })) return res.status(404).json({ success: false, message: "Image not found." });
    if (["logo", "favicon", "cover"].includes(kind)) media[kind] = null;
    else media[prop] = list.filter((item) => item.id !== assetId);
    draft.settings.media = media;
    await prisma.gym.updateMany({ where: { id: gym.id }, data: { websiteDraft: draft } });
    const keep = publicKeys(gym);
    const draftKeys = new Set(mediaKeys({ media }));
    await cleanupUnreferenced([target.key], new Set([...keep, ...draftKeys]));
    return res.json({ success: true, message: "Image removed from the draft. Publish changes to update the public website." });
  } catch (error) { return next(error); }
};

module.exports = {
  deleteGymMedia, getGymWebsiteSettings, getOwnerPublicWebsiteLink, publishGymWebsite, signMedia, updateGymProfile,
  updateGymWebsiteSettings, updateWebsiteContent, uploadGymMedia,
};

