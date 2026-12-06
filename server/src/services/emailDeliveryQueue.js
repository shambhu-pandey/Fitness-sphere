const crypto = require("node:crypto");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const emailService = require("./emailService");

const MAX_ATTEMPTS = Math.min(Math.max(Number(process.env.EMAIL_MAX_ATTEMPTS) || 5, 1), 10);
const LOCK_RECOVERY_MS = 10 * 60 * 1000;

const encryptionKey = () => {
  const secret = process.env.EMAIL_QUEUE_ENCRYPTION_KEY?.trim() || process.env.JWT_SECRET?.trim();
  if (!secret) throw Object.assign(new Error("Email queue encryption is unavailable."), { code: "EMAIL_QUEUE_ENCRYPTION_UNAVAILABLE" });
  return crypto.createHash("sha256").update(`fitness-sphere-email-queue:v1:${secret}`).digest();
};

const encryptPayload = (payload) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
};

const decryptPayload = (value) => {
  const [version, ivText, tagText, ciphertextText] = value.split(".");
  if (version !== "v1" || !ivText || !tagText || !ciphertextText) throw Object.assign(new Error("Email queue payload is invalid."), { code: "EMAIL_QUEUE_PAYLOAD_INVALID" });
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
  return JSON.parse(plaintext);
};

const claimJob = async (jobId) => {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LOCK_RECOVERY_MS);
  const rows = await prisma.$queryRaw`
    UPDATE "EmailDeliveryJob"
    SET "status" = 'processing'::"EmailDeliveryStatus", "lockedAt" = ${now},
        "attempts" = "attempts" + 1, "updatedAt" = ${now}
    WHERE "id" = ${jobId}
      AND (("status" = 'pending'::"EmailDeliveryStatus" AND "availableAt" <= ${now})
        OR ("status" = 'processing'::"EmailDeliveryStatus" AND "lockedAt" < ${staleBefore}))
      AND "attempts" < "maxAttempts"
    RETURNING "id", "encryptedPayload", "attempts", "maxAttempts"
  `;
  return rows[0] || null;
};

const finishJob = async (job, result) => prisma.emailDeliveryJob.update({
  where: { id: job.id },
  data: {
    status: "delivered", lockedAt: null, deliveredAt: new Date(),
    providerMessageId: typeof result.messageId === "string" ? result.messageId.slice(0, 160) : null,
    lastErrorCode: null,
  },
  select: { id: true, status: true, deliveredAt: true },
});

const failJob = async (job, error) => {
  const code = /^[A-Z0-9_-]{1,80}$/i.test(error?.code || "") ? error.code : "EMAIL_DELIVERY_FAILED";
  const final = job.attempts >= job.maxAttempts;
  const delay = Math.min(6 * 60 * 60 * 1000, 30_000 * (2 ** Math.max(0, job.attempts - 1)));
  await prisma.emailDeliveryJob.update({
    where: { id: job.id },
    data: {
      status: final ? "failed" : "pending", lockedAt: null,
      availableAt: final ? new Date() : new Date(Date.now() + delay),
      lastErrorCode: code,
    },
  });
  console.error(`[MAIL] Queued email ${code}; attempt ${job.attempts}/${job.maxAttempts}${final ? "; retries exhausted" : "; retry scheduled"}.`);
  return { id: job.id, status: final ? "failed" : "pending", lastErrorCode: code };
};

const processClaimedJob = async (job) => {
  try {
    const message = decryptPayload(job.encryptedPayload);
    const result = await emailService.sendFitnessSphereEmail(message);
    if (!Array.isArray(result?.accepted) || result.accepted.length === 0) {
      throw Object.assign(new Error("Email provider did not accept the message."), { code: "EMAIL_NOT_ACCEPTED" });
    }
    return finishJob(job, result);
  } catch (error) {
    return failJob(job, error);
  }
};

const enqueueEmail = async ({ gymId, templateKey, idempotencyKey, message, deliverImmediately = true }) => {
  if (typeof idempotencyKey !== "string" || !/^[a-zA-Z0-9._:-]{1,180}$/.test(idempotencyKey)) {
    throw Object.assign(new Error("Email idempotency key is invalid."), { code: "EMAIL_JOB_INVALID" });
  }
  const encryptedPayload = encryptPayload(message);
  let job;
  try {
    job = await prisma.emailDeliveryJob.create({
      data: { id: generateObjectId(), gymId: gymId || null, templateKey, encryptedPayload, idempotencyKey, maxAttempts: MAX_ATTEMPTS },
      select: { id: true, status: true, deliveredAt: true },
    });
  } catch (error) {
    if (error.code !== "P2002") throw error;
    job = await prisma.emailDeliveryJob.findUnique({ where: { idempotencyKey }, select: { id: true, status: true, deliveredAt: true } });
    if (!job) throw error;
  }
  if (deliverImmediately && ["pending", "processing"].includes(job.status)) {
    const claimed = await claimJob(job.id);
    if (claimed) return processClaimedJob(claimed);
  }
  return job;
};

const drainEmailQueue = async (limit = 20) => {
  const batchSize = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LOCK_RECOVERY_MS);
  const jobs = await prisma.$queryRaw`
    WITH candidates AS (
      SELECT "id" FROM "EmailDeliveryJob"
      WHERE (("status" = 'pending'::"EmailDeliveryStatus" AND "availableAt" <= ${now})
        OR ("status" = 'processing'::"EmailDeliveryStatus" AND "lockedAt" < ${staleBefore}))
        AND "attempts" < "maxAttempts"
      ORDER BY "availableAt", "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT ${batchSize}
    )
    UPDATE "EmailDeliveryJob" AS job
    SET "status" = 'processing'::"EmailDeliveryStatus", "lockedAt" = ${now},
        "attempts" = job."attempts" + 1, "updatedAt" = ${now}
    FROM candidates
    WHERE job."id" = candidates."id"
    RETURNING job."id", job."encryptedPayload", job."attempts", job."maxAttempts"
  `;
  return Promise.all(jobs.map(processClaimedJob));
};

const processEmailJobById = async (id) => {
  const claimed = await claimJob(id);
  if (claimed) return processClaimedJob(claimed);
  return prisma.emailDeliveryJob.findUnique({ where: { id }, select: { id: true, status: true, deliveredAt: true, lastErrorCode: true } });
};

const retryFailedJob = async (id) => prisma.emailDeliveryJob.updateMany({
  where: { id, status: "failed" },
  data: { status: "pending", availableAt: new Date(), lastErrorCode: null, lockedAt: null, attempts: 0, maxAttempts: MAX_ATTEMPTS },
});

module.exports = { enqueueEmail, drainEmailQueue, processEmailJobById, retryFailedJob, encryptPayload, decryptPayload };
