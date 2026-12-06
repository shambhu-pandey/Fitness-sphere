const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");

const categories = new Set(["system", "membership", "payment", "enquiry", "billing", "invitation"]);

const normalizeNotification = ({ category, title, preview, href }) => {
  if (!categories.has(category)) throw Object.assign(new Error("Notification category is invalid."), { code: "NOTIFICATION_INVALID" });
  const safeHref = typeof href === "string" && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href.slice(0, 500) : null;
  return {
    category,
    title: String(title || "Update").replace(/[\r\n\0]/g, " ").slice(0, 160),
    preview: String(preview || "You have a new update.").replace(/[\r\n\0]/g, " ").slice(0, 300),
    href: safeHref,
  };
};

const createForUser = async ({ gymId, userId, category, title, preview, href, dedupeKey }) => {
  const user = await prisma.user.findFirst({ where: { id: userId, gymId, status: "active" }, select: { id: true } });
  if (!user) return false;
  const preference = await prisma.notificationPreference.findUnique({ where: { gymId_userId: { gymId, userId } }, select: { disabledCategories: true } });
  if (preference?.disabledCategories.includes(category)) return false;
  const message = normalizeNotification({ category, title, preview, href });
  try {
    await prisma.notification.create({ data: { id: generateObjectId(), gymId, recipientUserId: userId, ...message, dedupeKey: dedupeKey?.slice(0, 180) || null } });
    return true;
  } catch (error) {
    if (dedupeKey && error.code === "P2002") return false;
    throw error;
  }
};

const createForGym = async ({ gymId, roles, category, title, preview, href, dedupeKey }) => {
  const users = await prisma.user.findMany({
    where: { gymId, status: "active", ...(roles?.length ? { role: { in: roles } } : {}) },
    select: { id: true },
  });
  if (!users.length) return 0;
  const preferences = await prisma.notificationPreference.findMany({
    where: { gymId, userId: { in: users.map(({ id }) => id) } },
    select: { userId: true, disabledCategories: true },
  });
  const disabledByUser = new Map(preferences.map((item) => [item.userId, new Set(item.disabledCategories)]));
  const message = normalizeNotification({ category, title, preview, href });
  const data = users.filter(({ id }) => !disabledByUser.get(id)?.has(category)).map(({ id }) => ({
    id: generateObjectId(), gymId, recipientUserId: id, ...message,
    dedupeKey: dedupeKey ? `${dedupeKey}:${id}`.slice(0, 180) : null,
  }));
  if (!data.length) return 0;
  const result = await prisma.notification.createMany({ data, skipDuplicates: true });
  return result.count;
};

const createForPlatformAdmins = async ({ category, title, preview, href, dedupeKey }) => {
  const admins = await prisma.platformAdmin.findMany({ where: { isActive: true }, select: { id: true } });
  if (!admins.length) return 0;
  const preferences = await prisma.notificationPreference.findMany({
    where: { platformAdminId: { in: admins.map(({ id }) => id) } },
    select: { platformAdminId: true, disabledCategories: true },
  });
  const disabledByAdmin = new Map(preferences.map((item) => [item.platformAdminId, new Set(item.disabledCategories)]));
  const message = normalizeNotification({ category, title, preview, href });
  const data = admins.filter(({ id }) => !disabledByAdmin.get(id)?.has(category))
    .map(({ id }) => ({ id: generateObjectId(), platformAdminId: id, ...message, dedupeKey: dedupeKey ? `${dedupeKey}:${id}`.slice(0, 180) : null }));
  if (!data.length) return 0;
  const result = await prisma.notification.createMany({ data, skipDuplicates: true });
  return result.count;
};

const listForUser = async ({ gymId, userId, platformAdminId, unreadOnly = false, take = 20, cursor }) => {
  const where = platformAdminId
    ? { platformAdminId, ...(unreadOnly ? { readAt: null } : {}) }
    : { gymId, recipientUserId: userId, ...(unreadOnly ? { readAt: null } : {}) };
  const rows = await prisma.notification.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(Number(take) || 20, 1), 50),
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    select: { id: true, category: true, title: true, preview: true, href: true, readAt: true, createdAt: true },
  });
  const unreadCount = await prisma.notification.count({ where: { ...where, readAt: null } });
  return { notifications: rows, unreadCount };
};

const markRead = async ({ id, gymId, userId, platformAdminId }) => prisma.notification.updateMany({
  where: { id, ...(platformAdminId ? { platformAdminId } : { gymId, recipientUserId: userId }) },
  data: { readAt: new Date() },
});

const markAllRead = async ({ gymId, userId, platformAdminId }) => prisma.notification.updateMany({
  where: { ...(platformAdminId ? { platformAdminId } : { gymId, recipientUserId: userId }), readAt: null },
  data: { readAt: new Date() },
});

const getPreference = async ({ gymId, userId, platformAdminId }) => {
  const where = platformAdminId ? { platformAdminId } : { gymId_userId: { gymId, userId } };
  return prisma.notificationPreference.findUnique({ where, select: { emailEnabled: true, disabledCategories: true } })
    .then((row) => row || { emailEnabled: true, disabledCategories: [] });
};

const savePreference = async ({ gymId, userId, platformAdminId, emailEnabled, disabledCategories }) => {
  if (!Array.isArray(disabledCategories) || disabledCategories.some((item) => !categories.has(item)) || typeof emailEnabled !== "boolean") {
    throw Object.assign(new Error("Notification preferences are invalid."), { code: "NOTIFICATION_PREFERENCE_INVALID" });
  }
  const id = generateObjectId();
  const data = { emailEnabled, disabledCategories };
  return platformAdminId
    ? prisma.notificationPreference.upsert({ where: { platformAdminId }, create: { id, platformAdminId, ...data }, update: data })
    : prisma.notificationPreference.upsert({ where: { gymId_userId: { gymId, userId } }, create: { id, gymId, userId, ...data }, update: data });
};

module.exports = { categories: [...categories], createForUser, createForGym, createForPlatformAdmins, listForUser, markRead, markAllRead, getPreference, savePreference };
