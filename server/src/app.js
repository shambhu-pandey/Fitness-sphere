
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const path = require("node:path");
const fs = require("node:fs");

const { prisma } = require("./config/prisma");
const errorHandler = require("./middleware/errorMiddleware");
const requestTimer = require("./middleware/requestTimer");
const { corsOriginAllowed } = require("./middleware/corsOriginPolicy");
const { getOptionalIntegrationStatus } = require("./config/environmentValidation");

const publicGymRoutes = require("./routes/publicGymRoutes");
const memberAuthRoutes = require("./routes/memberAuthRoutes");
const memberPortalRoutes = require("./routes/memberPortalRoutes");
const memberPortalRequestRoutes = require("./routes/memberPortalRequestRoutes");
const announcementRoutes = require("./routes/announcementRoutes");
const tenantTestRoutes = require("./routes/tenantTestRoutes");
const authRoutes = require("./routes/authRoutes");
const rbacTestRoutes = require("./routes/rbacTestRoutes");
const staffRoutes = require("./routes/staffRoutes");
const memberRoutes = require("./routes/memberRoutes");
const gymRoutes = require("./routes/gymRoutes");
const fileRoutes = require("./routes/fileRoutes");
const planRoutes = require("./routes/planRoutes");
const membershipRoutes = require("./routes/membershipRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const paymentWebhookRoutes = require("./routes/paymentWebhookRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const enquiryRoutes = require("./routes/enquiryRoutes");
const reportRoutes = require("./routes/reportRoutes");
const saasBillingRoutes = require("./routes/saasBillingRoutes");
const platformAuthRoutes = require("./routes/platformAuthRoutes");
const platformControlRoutes = require("./routes/platformControlRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const platformAnalyticsRoutes = require("./routes/platformAnalyticsRoutes");
const gymApplicationRoutes = require("./routes/gymApplicationRoutes");
const { acceptGymOwnerInvitation, inspectGymOwnerInvitation, getApplicationMedia, listGymApplications, provisionGymApplication, registerPlatformGymOwner, resendOwnerInvitation, reviewGymApplication, uploadApplicationMedia } = require("./controllers/gymApplicationController");
const { applicationMediaUpload } = require("./middleware/fileUploadMiddleware");
const { protectPlatformAdmin } = require("./middleware/platformAuthMiddleware");

const app = express();

if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

app.use(requestTimer);

// Security middleware
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin(origin, callback) {
      corsOriginAllowed(origin).then((allowed) => callback(null, allowed ? origin : false)).catch(callback);
    },
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-ID", "X-Tenant-Slug"],
    maxAge: 600,
  })
);

// API rate limiting (declare only once)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: (req) =>
    req.originalUrl.startsWith("/api/v1/webhooks/razorpay"),
});

app.use("/api", apiLimiter);
app.use("/api/v1", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

// Razorpay webhook must receive the untouched raw request body.
// Keep this before express.json().
app.use(
  "/api/v1/webhooks/razorpay",
  express.raw({ type: "application/json", limit: "1mb" }),
  paymentWebhookRoutes
);

// Request parsing
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const liveHealth = (req, res) => {
  if (app.locals.shuttingDown) return res.status(503).json({ success: false, status: "shutting_down" });
  return res.status(200).json({ success: true, status: "live" });
};

const readyHealth = async (req, res, next) => {
  if (app.locals.shuttingDown) return res.status(503).json({ success: false, status: "shutting_down" });
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      success: true,
      status: "ready",
      database: "connected",
      integrations: getOptionalIntegrationStatus(),
      build: process.env.RENDER_GIT_COMMIT || process.env.BUILD_COMMIT || null,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return next(error);
  }
};

app.get("/api/v1/health/live", liveHealth);
app.get("/api/v1/health/ready", readyHealth);
app.get("/api/v1/health", readyHealth);

// API routes
app.use("/api/v1/public/gym", publicGymRoutes);
app.use("/api/v1/member-auth", memberAuthRoutes);
app.use("/api/v1/member-portal", memberPortalRoutes);
app.use("/api/v1/member-requests", memberPortalRequestRoutes);
app.use("/api/v1/announcements", announcementRoutes);
app.use("/api/v1/test/tenant", tenantTestRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/test/rbac", rbacTestRoutes);
app.use("/api/v1/staff", staffRoutes);
app.use("/api/v1/gyms", gymRoutes);
app.use("/api/v1/files", fileRoutes);
app.use("/api/v1/members", memberRoutes);
app.use("/api/v1/plans", planRoutes);
app.use("/api/v1/memberships", membershipRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/attendance", attendanceRoutes);
app.use("/api/v1/enquiries", enquiryRoutes);
app.use("/api/v1/reports", reportRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/billing", saasBillingRoutes);
app.use("/api/v1/platform/auth", platformAuthRoutes);
app.use("/api/v1/platform/control-center", platformControlRoutes);
app.use("/api/v1/platform/analytics", platformAnalyticsRoutes);
app.use("/api/v1/gym-applications", gymApplicationRoutes);
app.post("/api/v1/gym-applications/:id/media/:kind", rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false }), applicationMediaUpload.single("file"), uploadApplicationMedia);
app.get("/api/v1/platform/applications/:id/media", protectPlatformAdmin, getApplicationMedia);
app.get("/api/v1/platform/applications", protectPlatformAdmin, listGymApplications);
app.post("/api/v1/platform/applications/direct-provision", protectPlatformAdmin, registerPlatformGymOwner);
app.patch("/api/v1/platform/applications/:id", protectPlatformAdmin, reviewGymApplication);
app.post("/api/v1/platform/applications/:id/provision", protectPlatformAdmin, provisionGymApplication);
app.post("/api/v1/platform/applications/:id/resend-invitation", protectPlatformAdmin, resendOwnerInvitation);
app.post("/api/v1/auth/invitations/accept", rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false }), acceptGymOwnerInvitation);
app.post("/api/v1/auth/invitations/inspect", rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false }), inspectGymOwnerInvitation);

const clientDist = path.resolve(__dirname, "../../client/dist");
if (process.env.NODE_ENV === "production" && fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: "1h", fallthrough: true }));
}

// 404 handler
app.use((req, res) => {
  if (process.env.NODE_ENV === "production" && fs.existsSync(clientDist)
    && !req.path.startsWith("/api/") && ["GET", "HEAD"].includes(req.method)) {
    res.setHeader("Cache-Control", "no-cache");
    return res.sendFile(path.join(clientDist, "index.html"));
  }
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

// Global error handler
app.use(errorHandler);

module.exports = app;
