import { existsSync } from "node:fs";
import postgres from "postgres";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString || connectionString.includes("[YOUR-DATABASE-PASSWORD]")) {
  console.error(
    "DATABASE_URL is not configured in .env.local. Uncomment DATABASE_URL and replace [YOUR-DATABASE-PASSWORD] with your Supabase Postgres password.",
  );
  process.exit(1);
}

const sql = postgres(connectionString, {
  prepare: false,
  ssl: "require",
});

try {
  const result = await sql`SELECT NOW() AS server_time`;
  console.log("Database connected successfully!");
  console.log(result);
} catch (error) {
  console.error("Database connection failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
