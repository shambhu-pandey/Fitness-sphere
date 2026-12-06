const { prisma } = require("../config/prisma");
const { createDownloadUrl, deleteObject, putObject } = require("../services/fileStorage");
const { validateUpload } = require("../utils/validateUpload");
const { createGymMediaKey, createStorageKey, isGymMediaKey, tenantPrefix } = require("../utils/storageKeys");
const { getWebsiteDraft, mediaKeys } = require("../services/gymWebsiteDraft");

const isGymLogoKey = (key, gymId) =>
  (typeof key === "string" && key.startsWith(tenantPrefix(gymId, "logos"))) || isGymMediaKey({ key, gymId, kind: "logo" });

const getGymLogoUrl = async (req, res, next) => {
  try {
    const gym = await prisma.gym.findUnique({
      where: { id: req.gym.id },
      select: { id: true, logo: true, websiteSettings: true, websiteDraft: true },
    });
    const draft = gym ? getWebsiteDraft(gym) : null;
    const key = draft?.settings.media.logo?.key || gym?.logo;
    if (!key) return res.status(200).json({ success: true, logoUrl: null, canDelete: false });
    if (!isGymLogoKey(key, req.gym.id)) {
      return res.status(200).json({ success: true, logoUrl: key, canDelete: false });
    }

    const download = await createDownloadUrl(key);
    return res.status(200).json({
      success: true,
      logoUrl: download.url,
      canDelete: true,
      expiresInSeconds: download.expiresIn,
    });
  } catch (error) {
    return next(error);
  }
};

const uploadGymLogo = async (req, res, next) => {
  let newKey;
  try {
    const currentGym = await prisma.gym.findUnique({
      where: { id: req.gym.id },
      select: { id: true, logo: true, websiteSettings: true, websiteDraft: true },
    });
    if (!currentGym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(currentGym);
    const currentLogo = draft.settings.media.logo?.key;
    const fileInfo = await validateUpload(req.file, "logos");
    newKey = createGymMediaKey({ gymId: req.gym.id, kind: "logo", extension: fileInfo.extension });
    await putObject({ key: newKey, body: req.file.buffer, contentType: fileInfo.contentType });
    const download = await createDownloadUrl(newKey, fileInfo.contentType);

    draft.settings.media.logo = {
      id: require("node:crypto").randomUUID(), key: newKey, alt: "Gym logo",
      contentType: fileInfo.contentType, size: req.file.size, uploadedAt: new Date().toISOString(), isActive: true,
    };
    const updated = await prisma.gym.updateMany({
      where: { id: req.gym.id },
      data: { websiteDraft: draft },
    });
    if (updated.count !== 1) {
      throw Object.assign(new Error("Gym not found."), { status: 404, code: "GYM_NOT_FOUND" });
    }

    const stillPublic = new Set([...mediaKeys(currentGym.websiteSettings), currentGym.logo].filter(Boolean));
    const stillDraft = new Set(mediaKeys(draft.settings));
    if (isGymLogoKey(currentLogo, req.gym.id) && !stillPublic.has(currentLogo) && !stillDraft.has(currentLogo)) {
      await deleteObject(currentLogo).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      key: newKey,
      logoUrl: download.url,
      canDelete: true,
      draft: true,
      expiresInSeconds: download.expiresIn,
    });
  } catch (error) {
    if (newKey) await deleteObject(newKey).catch(() => {});
    return next(error);
  }
};

const deleteGymLogo = async (req, res, next) => {
  try {
    const gym = await prisma.gym.findUnique({
      where: { id: req.gym.id },
      select: { id: true, logo: true, websiteSettings: true, websiteDraft: true },
    });
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const draft = getWebsiteDraft(gym);
    const key = draft.settings.media.logo?.key;
    if (!isGymLogoKey(key, req.gym.id)) {
      return res.status(404).json({ success: false, message: "Gym logo not found." });
    }
    draft.settings.media.logo = null;
    await prisma.gym.updateMany({ where: { id: req.gym.id }, data: { websiteDraft: draft } });
    const stillPublic = new Set([...mediaKeys(gym.websiteSettings), gym.logo].filter(Boolean));
    if (!stillPublic.has(key)) await deleteObject(key).catch(() => {});
    return res.status(200).json({ success: true, message: "Logo removed from the draft. Publish changes to update the public website." });
  } catch (error) {
    return next(error);
  }
};

module.exports = { deleteGymLogo, getGymLogoUrl, uploadGymLogo };
