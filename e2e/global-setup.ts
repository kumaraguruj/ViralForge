import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import pg from "pg";
import { E2E_ENV } from "./env";

/** Fresh database (migrated + seeded), fresh data dir and an empty Redis DB for every e2e run. */
export default async function globalSetup(): Promise<void> {
  const env = { ...process.env, DATABASE_URL: E2E_ENV.DATABASE_URL };
  execFileSync("pnpm", ["--filter", "@viralforge/db", "migrate"], { env, stdio: "inherit" });
  const client = new pg.Client({ connectionString: E2E_ENV.DATABASE_URL });
  await client.connect();
  await client.query("TRUNCATE channels, runs, uploads, quota_usage, tool_calls, activity, settings RESTART IDENTITY CASCADE");
  await client.query("DROP SCHEMA IF EXISTS public_checkpoints CASCADE");
  await client.query("DELETE FROM checkpoints").catch(() => {});
  await client.query("DELETE FROM checkpoint_writes").catch(() => {});
  await client.query("DELETE FROM checkpoint_blobs").catch(() => {});
  await client.end();
  execFileSync("pnpm", ["--filter", "@viralforge/db", "seed"], { env, stdio: "inherit" });
  rmSync(E2E_ENV.DATA_DIR, { recursive: true, force: true });
  execFileSync("redis-cli", ["-n", "5", "FLUSHDB"]);
}
