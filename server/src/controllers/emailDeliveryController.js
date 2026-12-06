const { prisma } = require("../config/prisma");
const { drainEmailQueue, retryFailedJob, processEmailJobById } = require("../services/emailDeliveryQueue");
const generateObjectId = require("../utils/generateObjectId");

const listPlatformEmailJobs = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const take = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const statuses = ["pending", "processing", "delivered", "failed"];
    if (req.query.status && !statuses.includes(req.query.status)) return res.status(400).json({ success: false, message: "Invalid email delivery status." });
    const where = req.query.status ? { status: req.query.status } : {};
    const [jobs, total, counts] = await Promise.all([
      prisma.emailDeliveryJob.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        select: { id: true, gymId: true, templateKey: true, status: true, attempts: true, maxAttempts: true, availableAt: true, deliveredAt: true, providerMessageId: true, lastErrorCode: true, createdAt: true, updatedAt: true, gym: { select: { gymName: true } } } }),
      prisma.emailDeliveryJob.count({ where }),
      prisma.emailDeliveryJob.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return res.json({ success: true, jobs, counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])), total, page, pages: Math.max(1, Math.ceil(total / take)) });
  } catch (error) { return next(error); }
};

const retryPlatformEmailJob = async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ success: false, message: "Email job not found." });
    const result = await retryFailedJob(req.params.id);
    if (!result.count) return res.status(409).json({ success: false, message: "Only a failed email job can be retried." });
    const job = await processEmailJobById(req.params.id);
    await prisma.platformAuditLog.create({ data: {
      id: generateObjectId(), platformAdminId: req.platformAdmin.id, action: "emailDelivery.retry",
      entityType: "emailDeliveryJob", entityId: req.params.id, metadata: { resultingStatus: job?.status || "unknown" },
    } });
    return res.json({ success: true, job: { id: job.id, status: job.status, lastErrorCode: job.lastErrorCode || null } });
  } catch (error) { return next(error); }
};

const listGymCommunicationHistory = async (req, res, next) => {
  try {
    if (req.user.role !== "GYM_OWNER") return res.status(403).json({ success: false, message: "Only the gym owner can view communication delivery history." });
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const take = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const where = { gymId: req.gym.id };
    const [jobs, total] = await Promise.all([
      prisma.emailDeliveryJob.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        select: { id: true, templateKey: true, status: true, attempts: true, maxAttempts: true, availableAt: true, deliveredAt: true, lastErrorCode: true, createdAt: true } }),
      prisma.emailDeliveryJob.count({ where }),
    ]);
    return res.json({ success: true, jobs, total, page, pages: Math.max(1, Math.ceil(total / take)) });
  } catch (error) { return next(error); }
};

module.exports = { listPlatformEmailJobs, retryPlatformEmailJob, listGymCommunicationHistory };
