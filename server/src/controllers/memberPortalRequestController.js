const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const notificationService = require("../services/notificationService");
const { announcementSchema, reviewSchema, objectId } = require("../validators/memberPortalValidator");

const list = async (req, res, next) => {
  try {
    const status = req.query.status;
    if (status && !["pending", "approved", "rejected", "completed"].includes(status)) return res.status(400).json({ success: false, message: "Invalid request status." });
    const requests = await prisma.memberPortalRequest.findMany({
      where: { gymId: req.gym.id, ...(status ? { status } : {}) },
      include: { member: { select: { id: true, memberCode: true, user: { select: { name: true, email: true, phone: true } } } }, requestedPlan: { select: { id: true, name: true, price: true, durationValue: true, durationUnit: true } }, currentMembership: { select: { id: true, endDate: true, status: true, plan: { select: { name: true } } } } },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    });
    return res.json({ success: true, requests });
  } catch (error) { return next(error); }
};

const review = async (req, res, next) => {
  try {
    if (!objectId.safeParse(req.params.id).success) return res.status(404).json({ success: false, message: "Membership request not found." });
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Review details are invalid.", errors: parsed.error.flatten() });
    const result = await prisma.memberPortalRequest.updateMany({
      where: { id: req.params.id, gymId: req.gym.id, status: "pending" },
      data: { status: parsed.data.status, reviewerNote: parsed.data.reviewerNote, reviewedBy: req.user.id, reviewedAt: new Date() },
    });
    if (!result.count) return res.status(409).json({ success: false, message: "This request has already been reviewed." });
    const request = await prisma.memberPortalRequest.findFirst({ where: { id: req.params.id, gymId: req.gym.id }, include: { member: { select: { userId: true, user: { select: { name: true } } } }, requestedPlan: { select: { name: true } } } });
    await notificationService.createForUser({ gymId: req.gym.id, userId: request.member.userId, category: "membership", title: `Membership request ${parsed.data.status}`, preview: `${request.requestedPlan.name}${parsed.data.reviewerNote ? ` — ${parsed.data.reviewerNote}` : ""}`, href: "/member/renew", dedupeKey: `member-portal-review:${request.id}` }).catch((error) => console.error(`[NOTIFICATION] Member request alert was not created (${error.code || "FAILED"}).`));
    return res.json({ success: true, request });
  } catch (error) { return next(error); }
};

const createAnnouncement = async (req, res, next) => {
  try {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Announcement details are invalid.", errors: parsed.error.flatten() });
    const announcement = await prisma.gymAnnouncement.create({ data: { id: generateObjectId(), gymId: req.gym.id, authorUserId: req.user.id, title: parsed.data.title, body: parsed.data.body, publishedAt: new Date() }, include: { author: { select: { name: true } } } });
    await notificationService.createForGym({ gymId: req.gym.id, roles: ["GYM_MEMBER"], category: "system", title: "New gym announcement", preview: announcement.title, href: "/member/announcements", dedupeKey: `gym-announcement:${announcement.id}` }).catch((error) => console.error(`[NOTIFICATION] Announcement alert was not created (${error.code || "FAILED"}).`));
    return res.status(201).json({ success: true, announcement });
  } catch (error) { return next(error); }
};

const listAnnouncements = async (req, res, next) => {
  try {
    const announcements = await prisma.gymAnnouncement.findMany({ where: { gymId: req.gym.id }, include: { author: { select: { name: true } } }, orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }] });
    return res.json({ success: true, announcements });
  } catch (error) { return next(error); }
};

module.exports = { createAnnouncement, list, listAnnouncements, review };
