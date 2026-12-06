const { prisma } = require("../config/prisma");
const { createMemberReceiptPdf, createSaasInvoicePdf } = require("../services/pdfDocumentService");

const idPattern = /^[a-f0-9]{24}$/i;
const sendPdf = (res, filename, buffer) => res.status(200).type("application/pdf").set("Content-Disposition", `attachment; filename="${filename}"`).send(buffer);

const downloadGymPaymentReceipt = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Receipt not found." });
    const payment = await prisma.payment.findFirst({
      where: { id: req.params.id, gymId: req.gym.id },
      include: {
        gym: { select: { gymName: true, email: true, phone: true, address: true, websiteSettings: true } },
        member: { include: { user: { select: { id: true, name: true, email: true } } } },
        plan: { select: { name: true } },
        membership: { select: { startDate: true, endDate: true, status: true } },
      },
    });
    if (!payment || !["captured", "partially_refunded", "refunded"].includes(payment.status)) return res.status(404).json({ success: false, message: "Receipt not found." });
    return sendPdf(res, `member-receipt-${payment.receipt || payment.id}.pdf`, await createMemberReceiptPdf(payment));
  } catch (error) { return next(error); }
};

const downloadMyPaymentReceipt = async (req, res, next) => {
  try {
    const member = await prisma.member.findFirst({ where: { gymId: req.gym.id, userId: req.user.id, status: "active" }, select: { id: true } });
    if (!member) return res.status(404).json({ success: false, message: "Receipt not found." });
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Receipt not found." });
    const payment = await prisma.payment.findFirst({
      where: { id: req.params.id, gymId: req.gym.id, memberId: member.id },
      include: {
        gym: { select: { gymName: true, email: true, phone: true, address: true, websiteSettings: true } },
        member: { include: { user: { select: { id: true, name: true, email: true } } } },
        plan: { select: { name: true } },
        membership: { select: { startDate: true, endDate: true, status: true } },
      },
    });
    if (!payment || !["captured", "partially_refunded", "refunded"].includes(payment.status)) return res.status(404).json({ success: false, message: "Receipt not found." });
    return sendPdf(res, `member-receipt-${payment.receipt || payment.id}.pdf`, await createMemberReceiptPdf(payment));
  } catch (error) { return next(error); }
};

const findSaasInvoice = (gymId, id) => prisma.platformInvoice.findFirst({
  where: { id, gymId },
  include: {
    gym: { select: { gymName: true, email: true, phone: true, address: true } },
    plan: { select: { name: true } },
    subscription: { select: { currentPeriodStart: true, currentPeriodEnd: true } },
    payments: { where: { status: { in: ["captured", "refunded"] } }, select: { status: true, razorpayPaymentId: true, paidAt: true }, orderBy: { createdAt: "desc" } },
  },
});

const downloadSaasInvoice = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Invoice not found." });
    const invoice = await findSaasInvoice(req.gym.id, req.params.id);
    if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found." });
    return sendPdf(res, `${invoice.invoiceNumber}.pdf`, await createSaasInvoicePdf(invoice));
  } catch (error) { return next(error); }
};

const listPlatformInvoices = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const take = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const where = req.query.status && ["pending", "paid", "overdue", "void"].includes(req.query.status) ? { status: req.query.status } : {};
    const [rows, total] = await Promise.all([
      prisma.platformInvoice.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take,
        include: { gym: { select: { id: true, gymName: true } }, plan: { select: { name: true } }, payments: { select: { status: true, razorpayPaymentId: true, paidAt: true } } } }),
      prisma.platformInvoice.count({ where }),
    ]);
    return res.json({ success: true, invoices: rows.map((invoice) => ({ ...invoice, amount: Number(invoice.amount), subtotalAmount: Number(invoice.subtotalAmount), taxAmount: Number(invoice.taxAmount), taxRatePercent: Number(invoice.taxRatePercent) })), total, page, pages: Math.max(1, Math.ceil(total / take)) });
  } catch (error) { return next(error); }
};

const downloadPlatformInvoice = async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(404).json({ success: false, message: "Invoice not found." });
    const invoice = await prisma.platformInvoice.findUnique({ where: { id: req.params.id }, include: {
      gym: { select: { gymName: true, email: true, phone: true, address: true } }, plan: { select: { name: true } },
      subscription: { select: { currentPeriodStart: true, currentPeriodEnd: true } },
      payments: { where: { status: { in: ["captured", "refunded"] } }, select: { status: true, razorpayPaymentId: true, paidAt: true }, orderBy: { createdAt: "desc" } },
    } });
    if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found." });
    return sendPdf(res, `${invoice.invoiceNumber}.pdf`, await createSaasInvoicePdf(invoice));
  } catch (error) { return next(error); }
};

module.exports = { downloadGymPaymentReceipt, downloadMyPaymentReceipt, downloadSaasInvoice, listPlatformInvoices, downloadPlatformInvoice };
