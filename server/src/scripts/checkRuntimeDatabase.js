require("dotenv").config({ quiet: true });

const { connectPrisma, disconnectPrisma } = require("../config/prisma");

const check = async () => {
  try {
    await connectPrisma();
    console.log("Runtime Prisma connection succeeded.");
  } catch (error) {
    const code = error?.errorCode || error?.code || error?.name || "UNKNOWN";
    const safeMessage = String(error?.message || "")
      .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[DATABASE_URL REDACTED]")
      .replace(/\b[a-z0-9.-]+\.pooler\.supabase\.com\b/gi, "[DB HOST]")
      .replace(/\b[a-z0-9.-]+\.supabase\.co\b/gi, "[DB HOST]")
      .replace(/:\d{2,5}\b/g, ":[PORT]")
      .split(/\r?\n/).slice(0, 5).join(" ").slice(0, 300);
    console.error(`Runtime Prisma connection failed (${String(code).replace(/[^A-Za-z0-9_-]/g, "")}): ${safeMessage}`);
    process.exitCode = 1;
  } finally {
    try { await disconnectPrisma(); } catch { /* Preserve the primary connection result. */ }
  }
};

check();
