
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const directDatabaseUrl = new URL(env("DIRECT_URL"));
const sslMode = directDatabaseUrl.searchParams.get("sslmode");
if (!sslMode || sslMode === "prefer") {
  directDatabaseUrl.searchParams.set("sslmode", "require");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",
  datasource: {
    url: directDatabaseUrl.toString(),
  },
});
