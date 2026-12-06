const { PrismaClient } = require("../../generated/prisma");
const { getRuntimeDatabaseUrl } = require("./runtimeDatabaseUrl");
const { recordDatabaseCall } = require("../middleware/requestPerformanceContext");

// Runtime queries use Supabase's transaction pooler URL. DIRECT_URL remains
// dedicated to Prisma CLI operations through prisma.config.ts.
const runtimeDatabaseUrl = getRuntimeDatabaseUrl(process.env.DATABASE_URL);
const prisma = new PrismaClient(
  runtimeDatabaseUrl
    ? { datasources: { db: { url: runtimeDatabaseUrl } }, log: [{ level: "query", emit: "event" }] }
    : { log: [{ level: "query", emit: "event" }] }
);

const slowQueryThreshold = Number(process.env.SLOW_QUERY_THRESHOLD_MS) || 500;
const configuredReadRetries = Number(process.env.PRISMA_READ_RETRIES ?? 2);
const readRetryLimit = Number.isInteger(configuredReadRetries) ? Math.max(0, configuredReadRetries) : 2;
const retryableReadOperations = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);
const isTransientDatabaseError = (error) => ["P1001", "P1002", "P2024"].includes(error?.code || error?.errorCode)
  || (error?.name === "PrismaClientInitializationError" && /can't reach database server|timed out|connection pool/i.test(error.message || ""));
const getDatabaseErrorCode = (error) => error?.code || error?.errorCode
  || (error?.name === "PrismaClientInitializationError" && /can't reach database server/i.test(error.message || "") ? "P1001" : undefined);

const runReadWithRetry = async (operation) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientDatabaseError(error) || attempt >= readRetryLimit) throw error;
      const delay = 150 * (2 ** attempt);
      console.warn(`[Prisma] Transient database read failed (${getDatabaseErrorCode(error) || "temporary"}); retry ${attempt + 1}/${readRetryLimit} in ${delay}ms.`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
};

prisma.$on("query", (event) => {
  if (event.duration >= slowQueryThreshold) {
    console.warn(`[DB] Prisma query event durationMs=${event.duration} thresholdMs=${slowQueryThreshold}`);
  }
});

const wrapClient = (client) => new Proxy(client, {
  get(target, property) {
    const value = Reflect.get(target, property, target);
    if (property === "$transaction" && typeof value === "function") {
      return (input, options) => {
        if (typeof input === "function") {
          return value.call(target, (tx) => input(wrapClient(tx)), options);
        }
        return value.call(target, input, options);
      };
    }
    if (typeof property === "string" && !property.startsWith("$") && value && typeof value === "object") {
      return new Proxy(value, {
        get(delegate, operationName) {
          const method = Reflect.get(delegate, operationName, delegate);
          if (typeof method !== "function") return method;
          return (...args) => {
            recordDatabaseCall();
            const operation = () => method.apply(delegate, args);
            return retryableReadOperations.has(operationName) ? runReadWithRetry(operation) : operation();
          };
        },
      });
    }
    if (typeof property === "string" && property.startsWith("$") && typeof value === "function" && ["$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe"].includes(property)) {
      return (...args) => {
        recordDatabaseCall();
        const query = () => value.apply(target, args);
        return property === "$queryRaw" ? runReadWithRetry(query) : query();
      };
    }
    return typeof value === "function" ? value.bind(target) : value;
  },
});

const measuredPrisma = wrapClient(prisma);

const connectPrisma = async () => {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await prisma.$connect();
      return measuredPrisma;
    } catch (error) {
      const code = error.errorCode || error.code || (/can't reach database server/i.test(error.message || "") ? "P1001" : undefined);
      const transientInitialization = error.name === "PrismaClientInitializationError" && /can't reach database server|timed out|connection pool|error opening a tls connection/i.test(error.message || "");
      const retryable = ["P1001", "P1002", "P1008", "P1011", "P2024"].includes(code) || transientInitialization;
      if (!retryable || attempt === maxAttempts) throw error;
      const delay = 250 * (2 ** (attempt - 1));
      console.warn(`[Prisma] Database connection attempt ${attempt}/${maxAttempts} failed${code ? ` (${code})` : ""}; retrying in ${delay}ms.`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
};

const disconnectPrisma = async () => {
  await prisma.$disconnect();
};

module.exports = {
  prisma: measuredPrisma,
  connectPrisma,
  disconnectPrisma,
};
