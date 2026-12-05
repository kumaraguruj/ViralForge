import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { channels, createDb, runs, seed, uploads } from "../index";

const url = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const { db, close } = createDb(url);

async function truncateAll(): Promise<void> {
  await db.execute(sql`TRUNCATE channels, runs, uploads RESTART IDENTITY CASCADE`);
}

async function insertUpload(idempotencyKey: string): Promise<void> {
  const [channel] = await db.select().from(channels).where(eq(channels.handle, "@GoViralAI"));
  if (!channel) throw new Error("seed first");
  const [run] = await db.insert(runs).values({ channelId: channel.id, status: "publishing" }).returning();
  if (!run) throw new Error("run insert failed");
  await db.insert(uploads).values({ runId: run.id, channelId: channel.id, idempotencyKey, status: "pending" });
}

beforeEach(truncateAll);
afterAll(close);

describe("db schema", () => {
  it("seed creates @GoViralAI once", async () => {
    await seed(db);
    await seed(db);
    const rows = await db.select().from(channels).where(eq(channels.handle, "@GoViralAI"));
    expect(rows[0]).toMatchObject({ topicsOnly: false, closingCta: expect.stringContaining("{channel}") });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      language: "ta",
      regionCode: "IN",
      autopilot: false,
      allowTanglish: false,
      composioConnectedAccountId: null,
      tonePresets: ["sarcastic", "deadpan", "desi-relatable"],
      bannedTopics: ["religion", "communal", "politics", "tragedy", "death", "minors", "medical"],
    });
  });

  it("rejects duplicate upload idempotency key", async () => {
    await seed(db);
    await insertUpload("k1");
    await expect(insertUpload("k1")).rejects.toThrow();
  });
});
