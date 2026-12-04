import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { channels, createDb, seed } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { __resetGuardCache, createFakePort } from "@viralforge/core/composio/index";
import { verifyChannel } from "../lib/verify-channel";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const { db, close } = createDb(DB_URL);
afterAll(close);
beforeEach(async () => {
  __resetGuardCache();
  await db.execute(sql`TRUNCATE channels, runs RESTART IDENTITY CASCADE`);
  await seed(db);
});

async function channelWith(account: string | null) {
  const [ch] = await db.update(channels).set({ composioConnectedAccountId: account }).where(eq(channels.handle, "@GoViralAI")).returning();
  return ch!;
}

describe("verifyChannel", () => {
  it("returns 409 naming the actual channel when the account is Swamy Saranam", async () => {
    const ch = await channelWith("swamy");
    const composio = createFakePort({ channels: { swamy: { id: "UCaCD9CahXqjQPiRx8ITmHOg", title: "Swamy Saranam", handle: "@swamysaranamtamil" } } });
    const res = await verifyChannel({ db, composio, userId: "u" }, ch.id);
    expect(res).toEqual({ status: 409, body: { expected: "@GoViralAI", actual: "UCaCD9CahXqjQPiRx8ITmHOg", actualTitle: "Swamy Saranam" } });
    const [after] = await db.select().from(channels).where(eq(channels.id, ch.id));
    expect(after!.youtubeChannelId).toBeNull();
  });

  it("stores the YouTube channel id on first success when the handle matches", async () => {
    const ch = await channelWith("fake-goviralai");
    const res = await verifyChannel({ db, composio: createFakePort(), userId: "u" }, ch.id);
    expect(res).toMatchObject({ status: 200, body: { channelId: "UCfakeGoViralAI000000000", title: "GoViralAI" } });
    const [after] = await db.select().from(channels).where(eq(channels.id, ch.id));
    expect(after!.youtubeChannelId).toBe("UCfakeGoViralAI000000000");
  });

  it("returns 409 once a stored channel id no longer matches the account", async () => {
    const ch = await channelWith("fake-goviralai");
    await db.update(channels).set({ youtubeChannelId: "UCsomethingElse" }).where(eq(channels.id, ch.id));
    const res = await verifyChannel({ db, composio: createFakePort(), userId: "u" }, ch.id);
    expect(res.status).toBe(409);
  });

  it("returns 400 when no connected account is set", async () => {
    const ch = await channelWith(null);
    expect((await verifyChannel({ db, composio: createFakePort(), userId: "u" }, ch.id)).status).toBe(400);
  });
});
