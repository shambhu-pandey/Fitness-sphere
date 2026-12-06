const crypto = require("node:crypto");
const { runWithPerformanceContext } = require("./requestPerformanceContext");
const routeTemplate = require("../utils/routeTemplate");

const requestTimer = (req, res, next) => {
  const suppliedRequestId = String(req.headers["x-request-id"] || "");
  const requestId = /^[a-zA-Z0-9._:-]{8,100}$/.test(suppliedRequestId) ? suppliedRequestId : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  const start = process.hrtime.bigint();
  const context = { dbQueryCount: 0 };
  const threshold = Number(process.env.SLOW_REQUEST_THRESHOLD_MS) || 1000;

  res.on("finish", () => {
    const duration = Number(process.hrtime.bigint() - start) / 1e6;
    if (process.env.NODE_ENV !== "production" || duration >= threshold || process.env.PERFORMANCE_LOGGING === "true") {
      const route = routeTemplate(req);
      console.log(`[API] requestId=${requestId} ${req.method} ${route} status=${res.statusCode} durationMs=${duration.toFixed(2)} dbQueries=${context.dbQueryCount}`);
    }
  });

  runWithPerformanceContext(context, next);
};

module.exports = requestTimer;
