import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { channels, createDb, seed } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { __resetGuardCache, createFakePort } from "@viralforge/core";
import { parseWorkerEnv } from "../env";
import { flipToPublic } from "../publish-flip";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const { db, close } = createDb(DB_URL);
afterAll(close);
beforeEach(async () => {
  __resetGuardCache();
  await db.execute(sql`TRUNCATE channels, runs RESTART IDENTITY CASCADE`);
});

const base = { DATABASE_URL: DB_URL, REDIS_URL: "redis://localhost:6379", DATA_DIR: "/tmp/vf", APP_URL: "http://localhost:3000", COMPOSIO_USER_ID: "u1" };

describe("parseWorkerEnv", () => {
  it("requires Composio, Anthropic and ElevenLabs settings unless fakes are on", () => {
    expect(() => parseWorkerEnv({ ...base, VIRALFORGE_FAKE_EXTERNALS: "0" })).toThrow(/COMPOSIO_API_KEY[\s\S]*ANTHROPIC_API_KEY[\s\S]*ELEVENLABS_CONNECTED_ACCOUNT_ID/);
    expect(parseWorkerEnv({ ...base, VIRALFORGE_FAKE_EXTERNALS: "1" }).fake).toBe(true);
  });
});

describe("parseWorkerEnv empty values", () => {
  it("treats an empty variable (KEY=) as unset", () => {
    const env = parseWorkerEnv({ ...base, VIRALFORGE_FAKE_EXTERNALS: "1", ELEVENLABS_CONNECTED_ACCOUNT_ID: "", YOUTUBE_READ_CONNECTED_ACCOUNT_ID: "" });
    expect(env.ELEVENLABS_CONNECTED_ACCOUNT_ID).toBeUndefined();
    expect(env.YOUTUBE_READ_CONNECTED_ACCOUNT_ID).toBeUndefined();
    expect(() => parseWorkerEnv({ ...base, VIRALFORGE_FAKE_EXTERNALS: "0", COMPOSIO_API_KEY: "k", ANTHROPIC_API_KEY: "k", ELEVENLABS_CONNECTED_ACCOUNT_ID: "" })).toThrow(/ELEVENLABS_CONNECTED_ACCOUNT_ID/);
  });
});

describe("flipToPublic", () => {
  it("guards the channel identity, then sets the video public", async () => {
    await seed(db);
    const [ch] = await db
      .update(channels)
      .set({ composioConnectedAccountId: "fake-goviralai", youtubeChannelId: "UCfakeGoViralAI000000000" })
      .returning();
    const port = createFakePort();
    const execute = vi.spyOn(port, "execute");
    await flipToPublic({ db, composio: port, userId: "u1" }, { videoId: "v1", channelId: ch!.id });
    expect(execute.mock.calls.map((c) => c[0])).toEqual(["YOUTUBE_LIST_CHANNELS", "YOUTUBE_UPDATE_VIDEO"]);
    expect(execute.mock.calls[1]?.[1]).toEqual({ video_id: "v1", privacy_status: "public" });
  });

  it("refuses when the connected account belongs to another channel", async () => {
    await seed(db);
    const [ch] = await db.update(channels).set({ composioConnectedAccountId: "fake-goviralai", youtubeChannelId: "UCsomeoneElse" }).where(eq(channels.handle, "@GoViralAI")).returning();
    await expect(flipToPublic({ db, composio: createFakePort(), userId: "u1" }, { videoId: "v1", channelId: ch!.id })).rejects.toThrow(/Refusing to write/);
  });
});
