import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { quotaUsage, uploads } from "@viralforge/db";
import { createFakePort, type ComposioPort, __resetGuardCache } from "../../../composio";
import type { ContentDraft } from "../../../schemas";
import { createFsBlobStore } from "../../producer";
import { resetDb, seedChannelAndRun, testDb } from "../../../__tests__/support/db";
import { publish, QuotaExceededError, type PublishDecision, type PublisherDeps } from "../publisher";

const { db, close } = testDb();
afterAll(close);

const draft = {
  id: "draft-1",
  title: "Weather app had one job",
  description: "An original comedic take.",
  hashtags: ["#tamilcomedy", "#shorts"],
  tags: ["tamil comedy"],
  sourceAttribution: "https://www.youtube.com/watch?v=src123",
} as ContentDraft;
const meta = { title: "Weather app had one job", description: "An original comedic take.", tags: ["tamil comedy"] };

let files: { videoPath: string; thumbnailPath: string };
beforeEach(async () => {
  __resetGuardCache();
  await resetDb(db);
  const dir = await mkdtemp(join(tmpdir(), "pub-"));
  files = { videoPath: join(dir, "v.mp4"), thumbnailPath: join(dir, "t.png") };
  await writeFile(files.videoPath, "mp4");
  await writeFile(files.thumbnailPath, "png");
});

function spyPort(base: ComposioPort = createFakePort()) {
  return {
    execute: vi.fn(base.execute),
    proxy: vi.fn(base.proxy),
    stageFile: vi.fn(base.stageFile),
    getRawTool: vi.fn(base.getRawTool),
  };
}

async function setup(port = spyPort(), extra: Partial<PublisherDeps> = {}) {
  const { channel, runId } = await seedChannelAndRun(db);
  const blobRoot = await mkdtemp(join(tmpdir(), "blob-"));
  const deps: PublisherDeps = {
    composio: port,
    db,
    blob: createFsBlobStore(blobRoot, "http://localhost:3000/api/media"),
    userId: "u1",
    now: () => new Date("2026-12-03T10:00:00Z"),
    toolDeps: { sleep: async () => {} },
    ...extra,
  };
  const input = (decision: PublishDecision) => ({ runId, channel, draft, ...files, renderHash: "rh1", decision });
  return { port, deps, input, channel, runId };
}

const uploadCalls = (port: ReturnType<typeof spyPort>) => port.execute.mock.calls.filter((c) => c[0] === "YOUTUBE_MULTIPART_UPLOAD_VIDEO");

describe("publish", () => {
  it("never uploads when the identity guard fails", async () => {
    const port = spyPort(createFakePort({ channels: { "fake-goviralai": { id: "UCaCD9CahXqjQPiRx8ITmHOg", title: "Swamy Saranam", handle: "@swamysaranamtamil" } } }));
    const { deps, input } = await setup(port);
    await expect(publish(deps, input({ type: "private", meta }))).rejects.toThrow(/Swamy Saranam/);
    expect(uploadCalls(port)).toHaveLength(0);
    expect(port.stageFile).not.toHaveBeenCalled();
  });

  it("uploads private, then sets public for publishNow with the synthetic-media disclosure", async () => {
    const { port, deps, input } = await setup();
    const res = await publish(deps, input({ type: "publishNow", meta }));
    expect(uploadCalls(port)[0]?.[1]).toMatchObject({ privacyStatus: "private", categoryId: "23", title: meta.title });
    const put = port.proxy.mock.calls.find((c) => c[0].method === "PUT")?.[0];
    expect(put?.body).toMatchObject({ status: { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true } });
    expect(res).toMatchObject({ privacyStatus: "public", syntheticFlagSet: true, thumbnailSet: true, publishAt: null });
    expect(res.url).toBe(`https://www.youtube.com/shorts/${res.videoId}`);
  });

  it("returns the stored result on a repeated idempotency key", async () => {
    const { port, deps, input } = await setup();
    const first = await publish(deps, input({ type: "private", meta }));
    const second = await publish(deps, input({ type: "private", meta }));
    expect(second).toEqual(first);
    expect(uploadCalls(port)).toHaveLength(1);
    expect(await db.select().from(uploads)).toHaveLength(1);
  });

  it("re-stages once on a 404 from an expired staged file, then succeeds", async () => {
    const base = createFakePort();
    let n = 0;
    const port = spyPort({
      ...base,
      execute: async (slug, args, ctx) => (slug === "YOUTUBE_MULTIPART_UPLOAD_VIDEO" && n++ === 0 ? { ok: false, status: 404, message: "staged file not found" } : base.execute(slug, args, ctx)),
    });
    const { deps, input } = await setup(port);
    await expect(publish(deps, input({ type: "private", meta }))).resolves.toMatchObject({ privacyStatus: "private" });
    expect(port.stageFile).toHaveBeenCalledTimes(2);
  });

  it("does not retry the upload itself on a 5xx (it may already have been accepted)", async () => {
    const base = createFakePort();
    const port = spyPort({
      ...base,
      execute: async (slug, args, ctx) => (slug === "YOUTUBE_MULTIPART_UPLOAD_VIDEO" ? { ok: false, status: 503, message: "upstream timeout" } : base.execute(slug, args, ctx)),
    });
    const { deps, input } = await setup(port);
    await expect(publish(deps, input({ type: "private", meta }))).rejects.toThrow(/503|timeout/);
    expect(uploadCalls(port)).toHaveLength(1);
  });

  it("throws after a second 404", async () => {
    const base = createFakePort();
    const port = spyPort({
      ...base,
      execute: async (slug, args, ctx) => (slug === "YOUTUBE_MULTIPART_UPLOAD_VIDEO" ? { ok: false, status: 404, message: "staged file not found" } : base.execute(slug, args, ctx)),
    });
    const { deps, input } = await setup(port);
    await expect(publish(deps, input({ type: "private", meta }))).rejects.toThrow(/404|staged/);
    expect(port.stageFile).toHaveBeenCalledTimes(2);
  });

  it("sets publishAt for a schedule and keeps the video private until then", async () => {
    const { port, deps, input } = await setup();
    const res = await publish(deps, input({ type: "schedule", publishAtUtc: "2026-12-03T14:30:00.000Z", meta }));
    const put = port.proxy.mock.calls.find((c) => c[0].method === "PUT")?.[0];
    expect(put?.body).toMatchObject({ status: { privacyStatus: "private", publishAt: "2026-12-03T14:30:00.000Z" } });
    expect(res.publishAt).toBe("2026-12-03T14:30:00.000Z");
  });

  it("keeps a scheduled video private and pending when the AI-content label can't be set", async () => {
    const base = createFakePort();
    const port = spyPort({ ...base, proxy: async () => ({ ok: false, status: 400, message: "containsSyntheticMedia: unknown field" }) });
    const { deps, input } = await setup(port);
    const res = await publish(deps, input({ type: "schedule", publishAtUtc: "2026-12-03T14:30:00.000Z", meta }));
    expect(res).toMatchObject({ privacyStatus: "private", syntheticFlagSet: false, pendingPublic: { type: "schedule", publishAtUtc: "2026-12-03T14:30:00.000Z" } });
  });

  it("never makes a publishNow video public without the AI-content label", async () => {
    const base = createFakePort();
    const port = spyPort({ ...base, proxy: async () => ({ ok: false, status: 400, message: "bad" }) });
    const { deps, input } = await setup(port);
    const res = await publish(deps, input({ type: "publishNow", meta }));
    expect(port.execute.mock.calls.some((c) => c[0] === "YOUTUBE_UPDATE_VIDEO")).toBe(false);
    expect(res).toMatchObject({ privacyStatus: "private", syntheticFlagSet: false, pendingPublic: { type: "publishNow" } });
  });

  it("has no pending step when the label was set", async () => {
    const { deps, input } = await setup();
    const res = await publish(deps, input({ type: "publishNow", meta }));
    expect(res.pendingPublic ?? null).toBeNull();
  });

  it("blocks before any write when the daily upload bucket is used up", async () => {
    const { port, deps, input, channel } = await setup();
    await db.insert(quotaUsage).values({ channelId: channel.id, quotaDay: "2026-12-03", unitsUsed: 0, uploadsUsed: 100 });
    await expect(publish(deps, input({ type: "private", meta }))).rejects.toBeInstanceOf(QuotaExceededError);
    expect(uploadCalls(port)).toHaveLength(0);
  });

  it("records quota on the Pacific-time day", async () => {
    const { deps, input, channel } = await setup(spyPort(), { now: () => new Date("2026-12-03T05:00:00Z") }); // 21:00 PT on Dec 2
    await publish(deps, input({ type: "private", meta }));
    const [row] = await db.select().from(quotaUsage);
    expect(row).toMatchObject({ channelId: channel.id, quotaDay: "2026-12-02", uploadsUsed: 1 });
    expect(row!.unitsUsed).toBeGreaterThanOrEqual(101);
  });

  it("description keeps the user's text, adds hashtags and ends with the source attribution", async () => {
    const { port, deps, input } = await setup();
    await publish(deps, input({ type: "private", meta }));
    const desc = String(uploadCalls(port)[0]?.[1].description);
    expect(desc.startsWith("An original comedic take.")).toBe(true);
    expect(desc).toContain("#tamilcomedy #shorts");
    expect(desc.endsWith("Inspired by: https://www.youtube.com/watch?v=src123")).toBe(true);
  });

  it("refuses a channel with no connected account", async () => {
    const { deps, input, channel } = await setup();
    const i = input({ type: "private", meta });
    await expect(publish(deps, { ...i, channel: { ...channel, composioConnectedAccountId: null } })).rejects.toThrow(/connected account/i);
  });
});
