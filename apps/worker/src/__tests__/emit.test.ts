import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { activity, channels, createDb, runs, seed, toolCalls } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { makeEmit, makeToolLog } from "../emit";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const { db, close } = createDb(DB_URL);
afterAll(close);
beforeEach(async () => {
  await db.execute(sql`TRUNCATE channels, runs, tool_calls, activity RESTART IDENTITY CASCADE`);
});

async function run() {
  await seed(db);
  const [ch] = await db.select().from(channels);
  const [r] = await db.insert(runs).values({ channelId: ch!.id, status: "scouting" }).returning();
  return r!.id;
}

describe("activity emit", () => {
  it("stores agent and detail with the event", async () => {
    const runId = await run();
    await makeEmit(db)({ runId, node: "scout", agent: "scout", kind: "progress", message: "Kept x", detail: { done: 3, total: 50 } });
    const [row] = await db.select().from(activity).where(eq(activity.runId, runId));
    expect(row).toMatchObject({ agent: "scout", kind: "progress", detail: { done: 3, total: 50 } });
  });

  it("turns each Composio tool call into a tool event for the right agent, and NOTIFYs it", async () => {
    const runId = await run();
    const listener = new pg.Client({ connectionString: DB_URL });
    await listener.connect();
    const got: string[] = [];
    listener.on("notification", (m) => got.push(m.payload ?? ""));
    await listener.query("LISTEN activity");
    await makeToolLog(db)({ slug: "YOUTUBE_LIST_MOST_POPULAR_VIDEOS", argsHash: "h", connectedAccountId: "ca", runId, attempt: 1, latencyMs: 412, status: "ok", error: null });
    await new Promise((r) => setTimeout(r, 150));
    expect(await db.select().from(toolCalls)).toHaveLength(1);
    const [row] = await db.select().from(activity).where(eq(activity.runId, runId));
    expect(row).toMatchObject({ agent: "scout", kind: "tool", latencyMs: 412, detail: { tool: "YOUTUBE_LIST_MOST_POPULAR_VIDEOS", attempt: 1, status: "ok" } });
    expect(got.some((p) => JSON.parse(p).detail?.tool === "YOUTUBE_LIST_MOST_POPULAR_VIDEOS")).toBe(true);
    await listener.end();
  });
});
