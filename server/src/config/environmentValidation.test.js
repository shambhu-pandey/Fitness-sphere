const assert = require("node:assert/strict");
const test = require("node:test");
const { validateProductionEnvironment } = require("./environmentValidation");

const snapshot = (names) => Object.fromEntries(names.map((name) => [name, process.env[name]]));
const restore = (values) => Object.entries(values).forEach(([name, value]) => value === undefined ? delete process.env[name] : process.env[name] = value);
const required = ["NODE_ENV", "DATABASE_URL", "DIRECT_URL", "JWT_SECRET", "BASE_DOMAIN", "CLIENT_URL", "CLIENT_URLS", "NODE_TLS_REJECT_UNAUTHORIZED", "EDGE_ROUTER_TOKEN", "RENDER_ORIGIN", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME", "R2_ENDPOINT", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_TARGET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"];

const setValidProductionConfig = () => {
  Object.assign(process.env, {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://db.example.test:6543/fitness?sslmode=require",
    DIRECT_URL: "postgresql://db.example.test:5432/fitness?sslmode=require",
    JWT_SECRET: "production-only-test-secret-with-more-than-32-characters",
    BASE_DOMAIN: "fitness.example.test",
    CLIENT_URL: "https://fitness.example.test",
    CLIENT_URLS: "https://admin.example.test",
  });
  for (const name of required.slice(7)) delete process.env[name];
};

test("production environment accepts TLS PostgreSQL URLs and an adequately sized secret", (t) => {
  const before = snapshot(required);
  t.after(() => restore(before));
  setValidProductionConfig();
  assert.deepEqual(validateProductionEnvironment(), []);
});

test("production environment rejects weak secrets, insecure origins and disabled TLS checks", (t) => {
  const before = snapshot(required);
  t.after(() => restore(before));
  setValidProductionConfig();
  process.env.JWT_SECRET = "short";
  process.env.CLIENT_URL = "http://fitness.example.test";
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  const errors = validateProductionEnvironment();
  assert.ok(errors.some((message) => message.includes("JWT_SECRET")));
  assert.ok(errors.some((message) => message.includes("HTTPS origins")));
  assert.ok(errors.some((message) => message.includes("NODE_TLS_REJECT_UNAUTHORIZED")));
});

test("Prisma migration URL rejects the Supabase transaction pooler", (t) => {
  const before = snapshot(required);
  t.after(() => restore(before));
  setValidProductionConfig();
  process.env.DIRECT_URL = "postgresql://pooler.example.pooler.supabase.com:6543/fitness?sslmode=require";
  assert.ok(validateProductionEnvironment().some((message) => message.includes("transaction pooler")));
});

test("partial R2, Cloudflare, edge and Razorpay configuration is rejected", (t) => {
  const before = snapshot(required);
  t.after(() => restore(before));
  setValidProductionConfig();
  process.env.R2_ACCOUNT_ID = "account";
  process.env.CLOUDFLARE_API_TOKEN = "token";
  process.env.EDGE_ROUTER_TOKEN = "too-short";
  process.env.RENDER_ORIGIN = "https://service.onrender.com";
  process.env.RAZORPAY_KEY_ID = "key";
  const errors = validateProductionEnvironment();
  assert.ok(errors.some((message) => message.includes("R2")));
  assert.ok(errors.some((message) => message.includes("Cloudflare")));
  assert.ok(errors.some((message) => message.includes("edge routing")));
  assert.ok(errors.some((message) => message.includes("Razorpay")));
});

test("R2 production endpoint must be the HTTPS account root", (t) => {
  const before = snapshot(required);
  t.after(() => restore(before));
  setValidProductionConfig();
  Object.assign(process.env, {
    R2_ACCOUNT_ID: "account",
    R2_ACCESS_KEY_ID: "key",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET_NAME: "private-assets",
    R2_ENDPOINT: "https://account.r2.cloudflarestorage.com/alternate-path",
  });
  assert.ok(validateProductionEnvironment().some((message) => message.includes("R2_ENDPOINT")));
});
