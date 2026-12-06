const { prisma } = require("../config/prisma");
const PERMISSIONS = require("../config/permissions");
const { createDownloadUrl, deleteObject, headObject, putObject } = require("../services/fileStorage");
const { validateUpload } = require("../utils/validateUpload");
const { createStorageKey, FILE_CATEGORIES, isTenantStorageKey } = require("../utils/storageKeys");

const CATEGORY_PERMISSIONS = {
  members: { read: PERMISSIONS.MEMBERS_VIEW, write: PERMISSIONS.MEMBERS_UPDATE, resource: "member" },
  trainers: { read: PERMISSIONS.STAFF_VIEW, write: PERMISSIONS.STAFF_UPDATE, resource: "trainer" },
  gallery: { read: PERMISSIONS.SETTINGS_MANAGE, write: PERMISSIONS.SETTINGS_MANAGE },
  documents: { read: PERMISSIONS.SETTINGS_MANAGE, write: PERMISSIONS.SETTINGS_MANAGE },
};

const requireFilePermission = (operation) => (req, res, next) => {
  const rule = CATEGORY_PERMISSIONS[req.params.category];
  if (!rule || !FILE_CATEGORIES.includes(req.params.category) || req.params.category === "logos") {
    return res.status(404).json({ success: false, message: "File category not found." });
  }

  const permission = operation === "read" ? rule.read : rule.write;
  const { role, permissions = [] } = req.user || {};
  if (role === "GYM_OWNER" || (role === "GYM_STAFF" && permissions.includes(permission))) {
    return next();
  }
  return res.status(403).json({ success: false, message: "You do not have permission to access this file." });
};

const validateResource = async (category, resourceId, gymId) => {
  if (!["members", "trainers"].includes(category)) return null;
  if (typeof resourceId !== "string" || !/^[0-9a-f]{24}$/i.test(resourceId)) {
    throw Object.assign(new Error("A valid resource ID is required."), {
      status: 400,
      code: "INVALID_RESOURCE_ID",
    });
  }

  if (category === "members") {
    const member = await prisma.member.findFirst({
      where: {
        id: resourceId.toLowerCase(),
        gymId,
        user: { is: { gymId, role: "GYM_MEMBER" } },
      },
      select: { id: true },
    });
    if (!member) throw Object.assign(new Error("Member not found."), { status: 404, code: "MEMBER_NOT_FOUND" });
    return member.id;
  }

  const trainer = await prisma.user.findFirst({
    where: { id: resourceId.toLowerCase(), gymId, role: "GYM_STAFF" },
    select: { id: true },
  });
  if (!trainer) throw Object.assign(new Error("Trainer not found."), { status: 404, code: "TRAINER_NOT_FOUND" });
  return trainer.id;
};

const uploadFile = async (req, res, next) => {
  try {
    const category = req.params.category;
    const fileInfo = await validateUpload(req.file, category);
    const resourceId = await validateResource(category, req.body.resourceId, req.gym.id);
    const key = createStorageKey({
      gymId: req.gym.id,
      category,
      resourceId,
      extension: fileInfo.extension,
    });

    await putObject({ key, body: req.file.buffer, contentType: fileInfo.contentType });
    try {
      const download = await createDownloadUrl(key, fileInfo.contentType);
      return res.status(201).json({
        success: true,
        key,
        downloadUrl: download.url,
        expiresInSeconds: download.expiresIn,
      });
    } catch (error) {
      await deleteObject(key).catch(() => {});
      throw error;
    }
  } catch (error) {
    return next(error);
  }
};

const getFileDownloadUrl = async (req, res, next) => {
  try {
    const { category } = req.params;
    const key = req.query.key;
    if (!isTenantStorageKey({ key, gymId: req.gym.id, category })) {
      return res.status(404).json({ success: false, message: "File not found." });
    }

    const object = await headObject(key);
    const download = await createDownloadUrl(key, object.ContentType);
    return res.status(200).json({
      success: true,
      downloadUrl: download.url,
      expiresInSeconds: download.expiresIn,
    });
  } catch (error) {
    return next(error);
  }
};

const deleteFile = async (req, res, next) => {
  try {
    const { category } = req.params;
    const key = req.query.key;
    if (!isTenantStorageKey({ key, gymId: req.gym.id, category })) {
      return res.status(404).json({ success: false, message: "File not found." });
    }

    await headObject(key);
    await deleteObject(key);
    return res.status(200).json({ success: true, message: "File deleted." });
  } catch (error) {
    return next(error);
  }
};

module.exports = { deleteFile, getFileDownloadUrl, requireFilePermission, uploadFile };
