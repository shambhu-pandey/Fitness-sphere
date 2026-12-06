const getRuntimeDatabaseUrl = (databaseUrl, connectionLimit = process.env.PRISMA_CONNECTION_LIMIT || "10") => {
  if (!databaseUrl) return undefined;
  const url = new URL(databaseUrl);
  const sslMode = url.searchParams.get("sslmode");
  if (!sslMode || sslMode === "prefer") url.searchParams.set("sslmode", "require");
  if (url.hostname.endsWith(".pooler.supabase.com") && Number(url.port || 5432) === 6543 && !url.searchParams.has("connection_limit")) {
    url.searchParams.set("connection_limit", connectionLimit);
  }
  return url.toString();
};

module.exports = { getRuntimeDatabaseUrl };
