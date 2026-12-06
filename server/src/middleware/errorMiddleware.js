const routeTemplate = require("../utils/routeTemplate");

const PRISMA_ERRORS = {
  P2002: { status: 409, message: "A record with these details already exists." },
  P2003: { status: 409, message: "A related record could not be found." },
  P2025: { status: 404, message: "The requested record was not found." },
  P1001: { status: 503, message: "Database temporarily unavailable." },
  P1002: { status: 503, message: "Database request timed out." },
  P1008: { status: 503, message: "Database request timed out." },
  P2024: { status: 503, message: "Database connection pool is busy." },
};

const STORAGE_ERRORS = {
  R2_NOT_CONFIGURED: { status: 503, message: "File storage is not configured." },
  R2_OBJECT_NOT_FOUND: { status: 404, message: "File not found." },
  R2_OPERATION_FAILED: { status: 502, message: "File storage is temporarily unavailable." },
};

const EMAIL_ERRORS = {
  EMAIL_NOT_CONFIGURED: { status: 503, message: "Email delivery is not configured. Set the Gmail SMTP settings before creating a Gym Owner." },
  EMAIL_DELIVERY_UNAVAILABLE: { status: 503, message: "Fitness Sphere could not verify Gmail SMTP or send its test email. Check the platform email settings and try again." },
};

const errorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const prismaCode = error.code || error.errorCode || (error.name === "PrismaClientInitializationError" && /can't reach database server|timed out/i.test(error.message || "") ? "P1001" : undefined);
  const prismaError = PRISMA_ERRORS[prismaCode];
  const storageError = STORAGE_ERRORS[error.code];
  const emailError = EMAIL_ERRORS[error.code];
  const multerError = error.code === "LIMIT_FILE_SIZE"
    ? { status: 413, message: "The uploaded file exceeds the size limit." }
    : error.code === "LIMIT_UNEXPECTED_FILE"
      ? { status: 400, message: "Upload one file using the 'file' field." }
      : null;
  const status = prismaError?.status || storageError?.status || emailError?.status || multerError?.status || error.status || error.statusCode || 500;
  const message = prismaError?.message ||
    storageError?.message ||
    emailError?.message ||
    multerError?.message ||
    (status < 500 && typeof error.message === "string"
      ? error.message
      : "Internal server error.");

  const log = status >= 500 ? console.error : console.warn;
  const details = {
    requestId: req.requestId || "unavailable",
    code: typeof prismaCode === "string" && /^[A-Z0-9_]+$/.test(prismaCode) ? prismaCode : "UNEXPECTED",
    name: typeof error.name === "string" && /^[A-Za-z0-9_]+$/.test(error.name) ? error.name : "Error",
    method: req.method,
    path: routeTemplate(req),
  };
  const modelName = error.meta?.modelName;
  if (typeof modelName === "string" && /^[A-Za-z0-9_]+$/.test(modelName)) details.model = modelName;
  log("[API_ERROR]", details);

  return res.status(status).json({
    success: false,
    message,
  });
};

module.exports = errorHandler;
