const PDFDocument = require("pdfkit");

const money = (value, currency = "INR") => `${currency} ${Number(value || 0).toFixed(2)}`;
const date = (value) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Not recorded";
const addressText = (address) => {
  if (!address) return "";
  if (typeof address === "string") return address;
  return [address.street, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(", ");
};

const makePdf = (title, draw) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: "A4", margin: 52, info: { Title: title, Author: "Fitness Sphere" } });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  doc.on("end", () => resolve(Buffer.concat(chunks)));
  doc.on("error", reject);
  try { draw(doc); doc.end(); } catch (error) { reject(error); }
});

const header = (doc, title, brand = "Fitness Sphere") => {
  doc.font("Helvetica-Bold").fontSize(21).fillColor("#b38325").text(brand, { continued: false });
  doc.moveDown(0.25).fontSize(10).fillColor("#7c7c7c").text("One Platform. Every Gym.");
  doc.moveDown(1.5).fontSize(20).fillColor("#191a1b").text(title);
  doc.moveDown(0.7).strokeColor("#dfb853").lineWidth(2).moveTo(52, doc.y).lineTo(543, doc.y).stroke();
  doc.moveDown(1);
};

const section = (doc, title, rows) => {
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#222").text(title);
  doc.moveDown(0.35);
  for (const [label, value] of rows) {
    if (value === undefined || value === null || value === "") continue;
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#606060").text(`${label}: `, { continued: true });
    doc.font("Helvetica").fontSize(9).fillColor("#222").text(String(value));
    doc.moveDown(0.25);
  }
  doc.moveDown(0.7);
};

const createMemberReceiptPdf = (payment) => makePdf(`Member receipt ${payment.receipt || payment.id}`, (doc) => {
  const gym = payment.gym;
  const brand = gym?.gymName || "Fitness Sphere Gym";
  const settings = gym?.websiteSettings && typeof gym.websiteSettings === "object" ? gym.websiteSettings : {};
  const address = addressText(gym?.address);
  header(doc, "MEMBER PAYMENT RECEIPT", brand);
  section(doc, "Gym", [["Gym", brand], ["Address", address], ["Email", gym?.email], ["Phone", gym?.phone]]);
  section(doc, "Receipt", [
    ["Receipt number", payment.receipt || `GYM-${payment.id}`],
    ["Payment date", date(payment.paidAt || payment.createdAt)],
    ["Status", payment.status],
    ["Payment method", payment.method || payment.metadata?.providerMethod || payment.provider],
    ["Transaction reference", payment.razorpayPaymentId || payment.refundReference || payment.receipt || payment.id],
  ]);
  section(doc, "Member", [["Name", payment.member?.user?.name], ["Member code", payment.member?.memberCode], ["Email", payment.member?.user?.email]]);
  section(doc, "Membership", [
    ["Plan", payment.plan?.name],
    ["Start date", date(payment.membership?.startDate)],
    ["End date", date(payment.membership?.endDate)],
    ["Membership status", payment.membership?.status],
  ]);
  doc.font("Helvetica-Bold").fontSize(12).fillColor("#222").text(`Paid amount: ${money(payment.amount, payment.currency)}`);
  if (Number(payment.refundAmount || 0) > 0) {
    doc.moveDown(0.4).font("Helvetica").fontSize(9).fillColor("#555").text(`Refunded: ${money(payment.refundAmount, payment.currency)} · Net: ${money(Number(payment.amount) - Number(payment.refundAmount), payment.currency)}`);
  }
  doc.moveDown(2).font("Helvetica").fontSize(8).fillColor("#777").text(`Issued by ${brand}. ${settings.description ? String(settings.description).slice(0, 180) : "Keep this receipt for your records."}`);
});

const createSaasInvoicePdf = (invoice) => makePdf(`Fitness Sphere invoice ${invoice.invoiceNumber}`, (doc) => {
  const gym = invoice.gym;
  header(doc, "FITNESS SPHERE SAAS INVOICE");
  section(doc, "Billed to", [
    ["Gym / legal name", gym?.gymName], ["Billing email", gym?.email],
    ["Phone", gym?.phone], ["Address", addressText(gym?.address)],
  ]);
  section(doc, "Invoice", [
    ["Invoice number", invoice.invoiceNumber], ["Invoice date", date(invoice.createdAt)],
    ["Due date", date(invoice.dueDate)], ["Billing period", `${invoice.billingCycle} · ${date(invoice.subscription?.currentPeriodStart)} to ${date(invoice.subscription?.currentPeriodEnd)}`],
    ["Plan", invoice.plan?.name], ["Status", invoice.status],
  ]);
  section(doc, "Amounts", [
    ["Subtotal", money(invoice.subtotalAmount ?? invoice.amount, invoice.currency)],
    [`Tax (${Number(invoice.taxRatePercent || 0).toFixed(2)}%)`, money(invoice.taxAmount || 0, invoice.currency)],
    ["Total", money(invoice.amount, invoice.currency)],
  ]);
  const captured = (invoice.payments || []).filter((payment) => payment.status === "captured");
  section(doc, "Payment", [
    ["Payment status", captured.length ? "Paid" : invoice.status],
    ["Transaction reference", captured.map((payment) => payment.razorpayPaymentId).filter(Boolean).join(", ") || "Not paid"],
    ["Payment date", date(invoice.paidAt || captured[0]?.paidAt)],
  ]);
  doc.moveDown(2).font("Helvetica").fontSize(8).fillColor("#777").text("This document is for Fitness Sphere software subscription billing. Gym member payments and gym revenue are recorded separately.");
});

module.exports = { createMemberReceiptPdf, createSaasInvoicePdf, addressText, money };
