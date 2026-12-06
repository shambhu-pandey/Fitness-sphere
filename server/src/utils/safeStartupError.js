const redactSensitiveText = (value, environment = process.env) => {
  let text = String(value || "");
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const configured = environment[key];
    if (configured) text = text.split(configured).join(`[${key} REDACTED]`);
  }
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, "[DATABASE_URL REDACTED]")
    .replace(/([?&](?:password|token|secret|sslcert|sslkey)=)[^&\s]+/gi, "$1[REDACTED]");
};

const safeStartupErrorDetails = (error, environment = process.env) => {
  const details = {
    name: error?.name || "Error",
    code: error?.errorCode || error?.code || (/can't reach database server/i.test(error?.message || "") ? "P1001" : "STARTUP_FAILED"),
    message: redactSensitiveText(error?.message || "Unknown startup error.", environment),
  };
  if (error?.stack) details.stack = redactSensitiveText(error.stack, environment);
  let cause = error?.cause;
  let depth = 0;
  while (cause && depth < 3) {
    details[`cause${depth + 1}`] = {
      name: cause.name || "Error",
      code: cause.code || undefined,
      message: redactSensitiveText(cause.message || String(cause), environment),
    };
    cause = cause.cause;
    depth += 1;
  }
  return details;
};

module.exports = { redactSensitiveText, safeStartupErrorDetails };
