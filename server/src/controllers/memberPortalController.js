const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { createDownloadUrl } = require("../services/fileStorage");
const notificationService = require("../services/notificationService");
const { loginSchema, profileSchema, passwordSchema, attendanceQuerySchema, requestSchema } = require("../validators/memberPortalValidator");

const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 24 * 60 * 60 * 1000 };
const invalid = (res, message, errors) => res.status(400).json({ success: false, message, ...(errors ? { errors } : {}) });
const getProfile = async (member, user) => {
  const [image, membership] = await Promise.all([
    member.profileImageKey ? createDownloadUrl(member.profileImageKey).catch(() => null) : null,
    prisma.membership.findFirst({ where: { gymId: member.gymId, memberId: member.id, status: "active", endDate: { gte: new Date() } }, include: { plan: { select: { id: true, name: true, type: true, description: true, benefits: true } } }, orderBy: [{ endDate: "desc" }, { createdAt: "desc" }] }),
  ]);
  return { id: member.id, memberCode: member.memberCode, name: user.name, email: user.email, phone: user.phone, dateOfBirth: member.dateOfBirth, gender: member.gender, address: member.address, joiningDate: member.joiningDate, status: member.status, profileImageUrl: image?.url || null, membership };
};

const context = (req, res) => res.json({ success: true, gym: { name: req.gym.gymName, slug: req.gym.slug, logo: req.gym.logo } });

const login = async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, "Enter a valid email and password.", parsed.error.flatten());
    const user = await prisma.user.findUnique({ where: { gymId_email: { gymId: req.gym.id, email: parsed.data.email.toLowerCase() } }, select: { id: true, gymId: true, name: true, email: true, passwordHash: true, phone: true, role: true, status: true, lastLoginAt: true } });
    const matches = user && user.role === "GYM_MEMBER" && user.status === "active" && await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!matches) return res.status(401).json({ success: false, message: "Invalid email or password." });
    const member = await prisma.member.findFirst({ where: { gymId: req.gym.id, userId: user.id, status: "active" }, select: { id: true } });
    if (!member) return res.status(401).json({ success: false, message: "Invalid email or password." });
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured.");
    const token = jwt.sign({ type: "member_portal", userId: user.id, gymId: user.gymId }, process.env.JWT_SECRET, { expiresIn: "1d" });
    await prisma.user.update({ where: { gymId_id: { gymId: user.gymId, id: user.id } }, data: { lastLoginAt: new Date() } });
    res.cookie("memberAccessToken", token, cookieOptions);
    const fullMember = await prisma.member.findFirst({ where: { id: member.id, gymId: req.gym.id }, select: { id: true, gymId: true, memberCode: true, dateOfBirth: true, gender: true, address: true, joiningDate: true, status: true, profileImageKey: true } });
    return res.json({ success: true, member: await getProfile(fullMember, user) });
  } catch (error) { return next(error); }
};

const logout = (req, res) => { res.clearCookie("memberAccessToken", cookieOptions); return res.json({ success: true }); };
const me = async (req, res, next) => { try { return res.json({ success: true, member: await getProfile(req.member, req.user) }); } catch (error) { return next(error); } };

const updateProfile = async (req, res, next) => {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, "Profile details are invalid.", parsed.error.flatten());
    await prisma.$transaction(async (tx) => {
      if (parsed.data.phone !== undefined) await tx.user.update({ where: { gymId_id: { gymId: req.gym.id, id: req.user.id } }, data: { phone: parsed.data.phone } });
      if (parsed.data.address) await tx.member.update({ where: { id: req.member.id }, data: { address: { ...(req.member.address || {}), ...parsed.data.address } } });
    });
    const user = await prisma.user.findUnique({ where: { gymId_id: { gymId: req.gym.id, id: req.user.id } }, select: { id: true, gymId: true, name: true, email: true, phone: true, role: true, status: true } });
    const member = await prisma.member.findFirst({ where: { id: req.member.id, gymId: req.gym.id }, select: { id: true, gymId: true, memberCode: true, dateOfBirth: true, gender: true, address: true, joiningDate: true, status: true, profileImageKey: true } });
    return res.json({ success: true, member: await getProfile(member, user) });
  } catch (error) { return next(error); }
};

const changePassword = async (req, res, next) => {
  try {
    const parsed = passwordSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, "Password details are invalid.", parsed.error.flatten());
    const user = await prisma.user.findUnique({ where: { gymId_id: { gymId: req.gym.id, id: req.user.id } }, select: { passwordHash: true } });
    if (!await bcrypt.compare(parsed.data.currentPassword, user.passwordHash)) return res.status(400).json({ success: false, message: "Current password is incorrect." });
    await prisma.user.update({ where: { gymId_id: { gymId: req.gym.id, id: req.user.id } }, data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), passwordChangedAt: new Date() } });
    res.clearCookie("memberAccessToken", cookieOptions);
    return res.json({ success: true, message: "Password changed. Please sign in again." });
  } catch (error) { return next(error); }
};

const memberships = async (req, res, next) => {
  try {
    const rows = await prisma.membership.findMany({ where: { gymId: req.gym.id, memberId: req.member.id }, include: { plan: { select: { id: true, name: true, type: true, description: true, benefits: true, price: true } } }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }] });
    return res.json({ success: true, memberships: rows });
  } catch (error) { return next(error); }
};

const plans = async (req, res, next) => {
  try {
    const rows = await prisma.membershipPlan.findMany({ where: { gymId: req.gym.id, status: "active", isPublic: true }, select: { id: true, name: true, description: true, type: true, durationValue: true, durationUnit: true, price: true, benefits: true }, orderBy: [{ price: "asc" }, { name: "asc" }] });
    return res.json({ success: true, plans: rows.map((plan) => ({ ...plan, price: Number(plan.price) })) });
  } catch (error) { return next(error); }
};

const attendance = async (req, res, next) => {
  try {
    const parsed = attendanceQuerySchema.safeParse(req.query);
    if (!parsed.success) return invalid(res, "Date range or pagination is invalid.", parsed.error.flatten());
    const { page, limit, from, to } = parsed.data;
    if (from && to && from > to) return invalid(res, "Start date must be on or before end date.");
    const where = { gymId: req.gym.id, memberId: req.member.id, ...(from || to ? { attendanceDate: { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lte: new Date(`${to}T00:00:00.000Z`) } : {}) } } : {}) };
    const [rows, total] = await Promise.all([
      prisma.attendance.findMany({ where, select: { id: true, attendanceDate: true, checkInAt: true, checkOutAt: true, status: true, method: true }, orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }], skip: (page - 1) * limit, take: limit }),
      prisma.attendance.count({ where }),
    ]);
    return res.json({ success: true, attendance: rows, total, page, limit, pages: Math.ceil(total / limit) });
  } catch (error) { return next(error); }
};

const notifications = {
  list: async (req, res, next) => { try { const result = await notificationService.listForUser({ gymId: req.gym.id, userId: req.user.id, take: Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 50), cursor: req.query.cursor, unreadOnly: req.query.unread === "true" }); return res.json({ success: true, ...result }); } catch (e) { return next(e); } },
  read: async (req, res, next) => { try { const result = await notificationService.markRead({ gymId: req.gym.id, userId: req.user.id, id: req.params.id }); return result.count ? res.json({ success: true }) : res.status(404).json({ success: false, message: "Notification not found." }); } catch (e) { return next(e); } },
  readAll: async (req, res, next) => { try { const result = await notificationService.markAllRead({ gymId: req.gym.id, userId: req.user.id }); return res.json({ success: true, updated: result.count }); } catch (e) { return next(e); } },
};

const announcements = async (req, res, next) => {
  try { const rows = await prisma.gymAnnouncement.findMany({ where: { gymId: req.gym.id, publishedAt: { lte: new Date() } }, select: { id: true, title: true, body: true, publishedAt: true, author: { select: { name: true } } }, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], take: 50 }); return res.json({ success: true, announcements: rows }); }
  catch (error) { return next(error); }
};

const createRequest = async (req, res, next) => {
  try {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, "Membership request details are invalid.", parsed.error.flatten());
    const { requestType, requestedPlanId, currentMembershipId, message } = parsed.data;
    const plan = await prisma.membershipPlan.findFirst({ where: { id: requestedPlanId, gymId: req.gym.id, status: "active", isPublic: true }, select: { id: true, price: true } });
    if (!plan) return res.status(404).json({ success: false, message: "This plan is currently unavailable." });
    const activeMembership = await prisma.membership.findFirst({ where: { gymId: req.gym.id, memberId: req.member.id, status: "active", endDate: { gte: new Date() } }, include: { plan: { select: { price: true } } }, orderBy: { endDate: "desc" } });
    if (requestType === "purchase" && activeMembership) return res.status(409).json({ success: false, message: "You already have an active membership." });
    if (requestType === "renewal" && !currentMembershipId) return invalid(res, "Choose the membership you want to renew.");
    if (requestType === "upgrade" && (!activeMembership || currentMembershipId !== activeMembership.id || Number(plan.price) <= Number(activeMembership.plan.price))) return res.status(400).json({ success: false, message: "An upgrade requires a higher-priced plan and your current active membership." });
    let currentMembership = null;
    if (currentMembershipId) currentMembership = await prisma.membership.findFirst({ where: { id: currentMembershipId, gymId: req.gym.id, memberId: req.member.id, status: { not: "cancelled" } }, select: { id: true, status: true } });
    if ((requestType === "renewal" || requestType === "upgrade") && !currentMembership) return res.status(404).json({ success: false, message: "Membership not found." });
    const lockKey = `${req.gym.id}:${req.member.id}`;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`;
      const duplicate = await tx.memberPortalRequest.findFirst({ where: { gymId: req.gym.id, memberId: req.member.id, status: { in: ["pending", "approved"] } }, select: { id: true } });
      if (duplicate) return { conflict: "REQUEST_EXISTS" };
      if (requestType === "purchase") {
        const active = await tx.membership.findFirst({ where: { gymId: req.gym.id, memberId: req.member.id, status: "active", endDate: { gte: new Date() } }, select: { id: true } });
        if (active) return { conflict: "ACTIVE_MEMBERSHIP_EXISTS" };
      } else {
        const current = await tx.membership.findFirst({ where: { id: currentMembership.id, gymId: req.gym.id, memberId: req.member.id, status: requestType === "upgrade" ? "active" : { not: "cancelled" }, ...(requestType === "upgrade" ? { endDate: { gte: new Date() } } : {}) }, select: { id: true } });
        if (!current) return { conflict: "CURRENT_MEMBERSHIP_CHANGED" };
      }
      const request = await tx.memberPortalRequest.create({ data: { id: generateObjectId(), gymId: req.gym.id, memberId: req.member.id, requestType, requestedPlanId, currentMembershipId: currentMembership?.id || null, message }, include: { requestedPlan: { select: { id: true, name: true, price: true } } } });
      return { request };
    }, { isolationLevel: "Serializable" });
    if (result.conflict === "REQUEST_EXISTS") return res.status(409).json({ success: false, message: "You already have a request awaiting review or payment." });
    if (result.conflict === "ACTIVE_MEMBERSHIP_EXISTS") return res.status(409).json({ success: false, message: "You already have an active membership." });
    if (result.conflict) return res.status(409).json({ success: false, message: "This membership changed while your request was being submitted. Refresh and try again." });
    const request = result.request;
    await notificationService.createForGym({ gymId: req.gym.id, roles: ["GYM_OWNER", "GYM_STAFF"], category: "membership", title: "Membership request", preview: `${req.user.name} submitted a ${requestType} request.`, href: "/admin/member-requests", dedupeKey: `member-portal-request:${request.id}` }).catch((error) => console.error(`[NOTIFICATION] Membership request alert was not created (${error.code || "FAILED"}).`));
    return res.status(201).json({ success: true, request });
  } catch (error) { return next(error); }
};

const listRequests = async (req, res, next) => { try { const requests = await prisma.memberPortalRequest.findMany({ where: { gymId: req.gym.id, memberId: req.member.id }, include: { requestedPlan: { select: { id: true, name: true, price: true } }, currentMembership: { select: { id: true, endDate: true, plan: { select: { name: true } } } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }); return res.json({ success: true, requests }); } catch (e) { return next(e); } };

module.exports = { announcements, attendance, changePassword, context, createRequest, listRequests, login, logout, me, memberships, notifications, plans, updateProfile };
