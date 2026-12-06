const { performance } = require("node:perf_hooks");

const origin = new URL(process.env.BMW_BENCH_ORIGIN || "http://localhost:5000");
const cookie = process.env.BMW_BENCH_COOKIE || "";
const tenant = process.env.BMW_BENCH_TENANT || "bmw-gym";
const samples = Math.max(3, Math.min(20, Number(process.env.BMW_BENCH_SAMPLES) || 10));
const endpoints = [
  { group: "owner", path: "/api/v1/auth/me" },
  { group: "owner", path: "/api/v1/members?page=1&limit=5" },
  { group: "owner", path: "/api/v1/reports/overview?period=month" },
  { group: "owner", path: "/api/v1/gyms/website" },
  { group: "public", path: "/api/v1/public/gym/site" },
  { group: "platform", path: "/api/v1/platform/control-center/overview" },
  { group: "platform", path: "/api/v1/platform/control-center/websites?page=1&limit=50" },
];
const group = process.env.BMW_BENCH_GROUP || "all";

if (!new Set(["localhost", "127.0.0.1", "::1"]).has(origin.hostname)) {
  throw new Error("Local benchmark refuses non-loopback hosts.");
}

const percentile = (values, fraction) => values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];

const run = async () => {
  console.log(`Local benchmark only; samples=${samples}. Cookies are not printed.`);
  for (const { group: endpointGroup, path: endpoint } of endpoints.filter((item) => group === "all" || item.group === group)) {
    const durations = [];
    let bytes = 0;
    let status = 0;
    for (let index = 0; index < samples; index += 1) {
      const headers = { "X-Tenant-Slug": tenant };
      if (cookie) headers.Cookie = cookie;
      const started = performance.now();
      const response = await fetch(new URL(endpoint, origin), { headers });
      const body = await response.arrayBuffer();
      durations.push(performance.now() - started);
      bytes = body.byteLength;
      status = response.status;
    }
    durations.sort((a, b) => a - b);
    const avg = durations.reduce((sum, value) => sum + value, 0) / durations.length;
    console.log(`[${endpointGroup}] ${endpoint} status=${status} avgMs=${avg.toFixed(1)} p50Ms=${percentile(durations, 0.5).toFixed(1)} p95Ms=${percentile(durations, 0.95).toFixed(1)} payloadBytes=${bytes}`);
  }
};

run().catch((error) => {
  console.error(`Local benchmark failed: ${error.message}`);
  process.exitCode = 1;
});
