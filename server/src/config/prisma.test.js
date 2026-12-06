const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma, connectPrisma } = require("./prisma");
const { getRuntimeDatabaseUrl } = require("./runtimeDatabaseUrl");
const { stubMethod } = require("../tests/runtimeTestUtils");

test("runtime Prisma URL keeps the transaction pooler and enforces TLS", () => {
  const runtime = new URL(getRuntimeDatabaseUrl("postgresql://user:pass@aws-0.pooler.supabase.com:6543/postgres?pgbouncer=true"));
  assert.equal(runtime.port, "6543");
  assert.equal(runtime.searchParams.get("sslmode"), "require");
  assert.equal(runtime.searchParams.get("pgbouncer"), "true");
  assert.equal(runtime.searchParams.get("connection_limit"), "10");
  assert.equal(getRuntimeDatabaseUrl(undefined), undefined);
});

test("Prisma startup retries transient pooler connection failures", async (t) => {
  let attempts = 0;
  stubMethod(t, prisma, "$connect", async () => {
    attempts += 1;
    if (attempts < 3) {
      const error = new Error("Can't reach database server.");
      error.name = "PrismaClientInitializationError";
      throw error;
    }
  });
  const connected = await connectPrisma();
  assert.equal(connected, prisma);
  assert.equal(attempts, 3);
});

test("Prisma startup preserves permanent initialization errors", async (t) => {
  const failure = Object.assign(new Error("Authentication failed."), { name: "PrismaClientInitializationError", errorCode: "P1000" });
  let attempts = 0;
  stubMethod(t, prisma, "$connect", async () => { attempts += 1; throw failure; });
  await assert.rejects(connectPrisma(), (error) => error === failure);
  assert.equal(attempts, 1);
});

test("Prisma retries a transient database error on reads but not on writes", async (t) => {
  let readAttempts = 0;
  stubMethod(t, prisma.platformAdmin, "findUnique", async () => {
    readAttempts += 1;
    if (readAttempts === 1) throw Object.assign(new Error("Pooler unavailable"), { code: "P1001" });
    return { id: "admin-id" };
  });
  const admin = await prisma.platformAdmin.findUnique({ where: { id: "admin-id" } });
  assert.equal(admin.id, "admin-id");
  assert.equal(readAttempts, 2);

  let writeAttempts = 0;
  stubMethod(t, prisma.platformAdmin, "update", async () => {
    writeAttempts += 1;
    throw Object.assign(new Error("Pooler unavailable"), { code: "P1001" });
  });
  await assert.rejects(prisma.platformAdmin.update({ where: { id: "admin-id" }, data: { isActive: true } }));
  assert.equal(writeAttempts, 1);
});
