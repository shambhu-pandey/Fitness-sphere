const assert = require("node:assert/strict");
const test = require("node:test");
const { safeStartupErrorDetails } = require("./safeStartupError");

test("startup diagnostics preserve Prisma details while redacting configured database URLs", () => {
  const databaseUrl = "postgresql://runtime_user:runtime_password@db.example.test:5432/gym?sslmode=require";
  const directUrl = "postgresql://direct_user:direct_password@pooler.example.test:5432/postgres?sslmode=require";
  const error = new Error(`Could not connect using ${databaseUrl}`);
  error.name = "PrismaClientInitializationError";
  error.code = "P1001";
  error.stack += `\nCaused by ${directUrl}`;
  error.cause = Object.assign(new Error(`TLS failed for ${directUrl}`), { code: "TLS_ERROR" });
  const details = safeStartupErrorDetails(error, { DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
  const serialized = JSON.stringify(details);
  assert.equal(details.name, "PrismaClientInitializationError");
  assert.equal(details.code, "P1001");
  assert.match(details.message, /Could not connect/);
  assert.match(details.stack, /Error:/);
  assert.equal(details.cause1.code, "TLS_ERROR");
  assert.equal(serialized.includes("runtime_password"), false);
  assert.equal(serialized.includes("direct_password"), false);
  assert.equal(serialized.includes(databaseUrl), false);
  assert.equal(serialized.includes(directUrl), false);
});
