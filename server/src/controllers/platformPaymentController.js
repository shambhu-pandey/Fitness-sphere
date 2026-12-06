const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { platformAccountStatusSchema } = require("../validators/paymentValidator");

const idPattern = /^[0-9a-f]{24}$/i;

const invalid = (res, parsed, message) => res.status(400).json({
  success: false,
  message,
  errors: parsed.error.flatten().fieldErrors,
});

const paging = (req) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const listPaymentAccounts = async (req, res, next) => {
  try {
    const { page, limit, skip } = paging(req);
    const status = String(req.query.status || "all");
    const search = String(req.query.search || "").trim().slice(0, 100);
    const allowedStatuses = ["all", "not_started", "pending", "active", "rejected", "restricted"];
    if (!allowedStatuses.includes(status)) return res.status(400).json({ success: false, message: "Invalid payment account status." });
    const conditions = [];
    if (status !== "all") {
      const matchingStatuses = [{ paymentAccount: { is: { status } } }];
      if (status === "not_started") matchingStatuses.push({ paymentAccount: { is: null } });
      conditions.push({ OR: matchingStatuses });
    }
    if (search) conditions.push({ OR: [
      { gymName: { contains: search, mode: "insensitive" } },
      { slug: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ] });
    const where = conditions.length ? { AND: conditions } : {};
    const [gyms, total] = await Promise.all([
      prisma.gym.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, gymName: true, slug: true, email: true, status: true,
          paymentAccount: { select: { id: true, provider: true, razorpayAccountId: true, status: true, requestedAt: true, verifiedAt: true, rejectionReason: true, updatedAt: true } },
        },
      }),
      prisma.gym.count({ where }),
    ]);
    return res.json({
      success: true,
      accounts: gyms.map((gym) => ({
        gym: { id: gym.id, gymName: gym.gymName, slug: gym.slug, email: gym.email, status: gym.status },
        account: gym.paymentAccount || { gymId: gym.id, provider: "razorpay", status: "not_started", razorpayAccountId: null },
      })),
      total, page, pages: Math.max(1, Math.ceil(total / limit)), limit,
    });
  } catch (error) { return next(error); }
};

const updatePaymentAccountStatus = async (req, res, next) => {
  try {
    const gymId = String(req.params.gymId || "");
    if (!idPattern.test(gymId)) return res.status(400).json({ success: false, message: "Invalid gym ID." });
    const parsed = platformAccountStatusSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed, "Invalid payment account status update.");
    const { status, razorpayAccountId, rejectionReason } = parsed.data;
    if (status === "active" && !razorpayAccountId) return res.status(400).json({ success: false, message: "An active account requires a verified Razorpay linked-account ID." });
    if (status === "rejected" && !rejectionReason) return res.status(400).json({ success: false, message: "A rejection reason is required." });
    const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { id: true, gymName: true, slug: true } });
    if (!gym) return res.status(404).json({ success: false, message: "Gym not found." });
    const current = await prisma.gymPaymentAccount.findUnique({ where: { gymId } });
    const account = await prisma.$transaction(async (tx) => {
      const updated = await tx.gymPaymentAccount.upsert({
        where: { gymId },
        create: {
          id: generateObjectId(), gymId, provider: "razorpay", status,
          razorpayAccountId: razorpayAccountId || null,
          requestedAt: current?.requestedAt || new Date(),
          verifiedAt: status === "active" ? new Date() : null,
          rejectionReason: rejectionReason || null,
        },
        update: {
          status,
          razorpayAccountId: razorpayAccountId === undefined ? undefined : razorpayAccountId,
          verifiedAt: status === "active" ? new Date() : null,
          rejectionReason: rejectionReason || null,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          id: generateObjectId(), platformAdminId: req.platformAdmin.id,
          action: "payment_account.status_changed", entityType: "gymPaymentAccount", entityId: updated.id,
          metadata: { gymId, gymName: gym.gymName, from: current?.status || "not_started", to: status, hasRazorpayAccountId: Boolean(razorpayAccountId) },
        },
      });
      return updated;
    });
    return res.json({ success: true, account });
  } catch (error) { return next(error); }
};

const listPlatformPayments = async (req, res, next) => {
  try {
    const { page, limit, skip } = paging(req);
    const status = String(req.query.status || "all");
    const allowedStatuses = ["all", "created", "captured", "failed", "refunded"];
    if (!allowedStatuses.includes(status)) return res.status(400).json({ success: false, message: "Invalid platform payment status." });
    const where = status === "all" ? {} : { status };
    const [payments, total, capturedByCurrency] = await Promise.all([
      prisma.platformPayment.findMany({ where, skip, take: limit, orderBy: { createdAt: "desc" }, include: { gym: { select: { id: true, gymName: true, slug: true } }, invoice: { include: { plan: { select: { id: true, code: true, name: true } } } } } }),
      prisma.platformPayment.count({ where }),
      prisma.platformPayment.groupBy({ by: ["currency"], where: { status: "captured" }, _sum: { amount: true } }),
    ]);
    return res.json({
      success: true,
      payments: payments.map((payment) => ({ ...payment, amount: Number(payment.amount), refundAmount: Number(payment.refundAmount || 0) })),
      summary: { capturedByCurrency: capturedByCurrency.map((item) => ({ currency: item.currency, amount: Number(item._sum.amount || 0) })) },
      total, page, pages: Math.max(1, Math.ceil(total / limit)), limit,
    });
  } catch (error) { return next(error); }
};

module.exports = { listPaymentAccounts, updatePaymentAccountStatus, listPlatformPayments };
