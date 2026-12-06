const { prisma } = require("../config/prisma");
const { createDownloadUrl, deleteObject, putObject } = require("../services/fileStorage");
const { validateUpload } = require("../utils/validateUpload");
const { createStorageKey, tenantPrefix } = require("../utils/storageKeys");

const normalizeMemberId = (id) =>
  typeof id === "string" && /^[0-9a-f]{24}$/i.test(id) ? id.toLowerCase() : null;

const isMemberImageKey = (key, gymId, memberId) =>
  typeof key === "string" &&
  key.startsWith(`${tenantPrefix(gymId, "members")}${memberId}/`);

const findTenantMember = async (memberId, gymId) => prisma.member.findFirst({
  where: {
    id: memberId,
    gymId,
    user: { is: { gymId, role: "GYM_MEMBER" } },
  },
  select: { id: true, profileImageKey: true },
});

const getMemberImageUrl = async (req, res, next) => {
  try {
    const memberId = normalizeMemberId(req.params.id);
    if (!memberId) return res.status(400).json({ success: false, message: "Invalid member ID." });
    const member = await findTenantMember(memberId, req.gym.id);
    if (!member) return res.status(404).json({ success: false, message: "Member not found." });
    if (!isMemberImageKey(member.profileImageKey, req.gym.id, member.id)) {
      return res.status(200).json({ success: true, imageUrl: null });
    }

    const download = await createDownloadUrl(member.profileImageKey);
    return res.status(200).json({
      success: true,
      imageUrl: download.url,
      expiresInSeconds: download.expiresIn,
    });
  } catch (error) {
    return next(error);
  }
};

const uploadMemberImage = async (req, res, next) => {
  let newKey;
  try {
    const memberId = normalizeMemberId(req.params.id);
    if (!memberId) return res.status(400).json({ success: false, message: "Invalid member ID." });
    const member = await findTenantMember(memberId, req.gym.id);
    if (!member) return res.status(404).json({ success: false, message: "Member not found." });

    const fileInfo = await validateUpload(req.file, "members");
    newKey = createStorageKey({
      gymId: req.gym.id,
      category: "members",
      resourceId: member.id,
      extension: fileInfo.extension,
    });
    await putObject({ key: newKey, body: req.file.buffer, contentType: fileInfo.contentType });
    const download = await createDownloadUrl(newKey, fileInfo.contentType);

    const updated = await prisma.member.updateMany({
      where: { id: member.id, gymId: req.gym.id },
      data: { profileImageKey: newKey },
    });
    if (updated.count !== 1) {
      throw Object.assign(new Error("Member not found."), { status: 404, code: "MEMBER_NOT_FOUND" });
    }

    if (isMemberImageKey(member.profileImageKey, req.gym.id, member.id)) {
      await deleteObject(member.profileImageKey).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      imageUrl: download.url,
      expiresInSeconds: download.expiresIn,
    });
  } catch (error) {
    if (newKey) await deleteObject(newKey).catch(() => {});
    return next(error);
  }
};

const deleteMemberImage = async (req, res, next) => {
  try {
    const memberId = normalizeMemberId(req.params.id);
    if (!memberId) return res.status(400).json({ success: false, message: "Invalid member ID." });
    const member = await findTenantMember(memberId, req.gym.id);
    if (!member) return res.status(404).json({ success: false, message: "Member not found." });
    if (!isMemberImageKey(member.profileImageKey, req.gym.id, member.id)) {
      return res.status(404).json({ success: false, message: "Member image not found." });
    }

    await deleteObject(member.profileImageKey);
    await prisma.member.updateMany({
      where: { id: member.id, gymId: req.gym.id, profileImageKey: member.profileImageKey },
      data: { profileImageKey: "" },
    });
    return res.status(200).json({ success: true, message: "Member image deleted." });
  } catch (error) {
    return next(error);
  }
};

module.exports = { deleteMemberImage, getMemberImageUrl, uploadMemberImage };
