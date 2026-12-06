require("dotenv").config();

const { safeStartupErrorDetails } = require("./utils/safeStartupError");
const { assertProductionEnvironment } = require("./config/environmentValidation");

const PORT = process.env.PORT ? Number(process.env.PORT) : 5000;
const TRANSIENT_DATABASE_CODES = new Set(["P1001", "P1002", "P2024"]);
let httpServer;
let shutdownPromise;
let stopJobs;
let app;
let connectPrisma;
let disconnectPrisma;
let startBatch6Jobs;

const startServer = async () => {
  assertProductionEnvironment();
  app = require("./app");
  ({ connectPrisma, disconnectPrisma } = require("./config/prisma"));
  ({ startBatch6Jobs } = require("./jobs/batch6Jobs"));
  try {
    await connectPrisma();
  } catch (error) {
    const code = error.errorCode || error.code;
    if (!TRANSIENT_DATABASE_CODES.has(code)) throw error;
    console.warn(`[Prisma] Database unavailable at startup (${code}); starting API and retrying on requests.`);
  }
  httpServer = await new Promise((resolve, reject) => {
    const server = app.listen(PORT, () => resolve(server));
    server.once("error", reject);
  });
  stopJobs = startBatch6Jobs();

  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Health: http://localhost:${PORT}/api/v1/health`);
  return httpServer;
};

const shutdown = async () => {
  if (shutdownPromise) return shutdownPromise;

  shutdownPromise = (async () => {
    if (app) app.locals.shuttingDown = true;
    stopJobs?.();
    stopJobs = null;
    if (httpServer) {
      const serverToClose = httpServer;
      const forceCloseTimer = setTimeout(() => serverToClose.closeAllConnections?.(), 25000);
      forceCloseTimer.unref?.();
      try {
        await new Promise((resolve, reject) => {
          serverToClose.close((error) => (error ? reject(error) : resolve()));
        });
      } finally { clearTimeout(forceCloseTimer); }
      httpServer = null;
    }

    if (disconnectPrisma) await disconnectPrisma();
  })();

  return shutdownPromise;
};

if (require.main === module) {
  const handleSignal = (signal) => {
    console.log(`Received ${signal}; shutting down.`);
    shutdown().catch((error) => {
      console.error("Server shutdown failed.", {
        code: error.code || error.name || "SHUTDOWN_FAILED",
      });
      process.exitCode = 1;
    });
  };

  process.once("SIGINT", () => handleSignal("SIGINT"));
  process.once("SIGTERM", () => handleSignal("SIGTERM"));

  startServer().catch(async (error) => {
    console.error("Server startup failed.", safeStartupErrorDetails(error));
    process.exitCode = 1;
    if (disconnectPrisma) await disconnectPrisma().catch(() => {});
  });
}

module.exports = { startServer, shutdown };
