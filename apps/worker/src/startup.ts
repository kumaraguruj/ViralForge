import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  createComposioPort,
  createFsBlobStore,
  createLlmPort,
  createPostgresCheckpointer,
  createS3BlobStore,
  fakeElevenLabsHandler,
  SLICE1_SLUGS,
  SLUG_SNAPSHOT,
  verifySlugs,
  type GraphDeps,
} from "@viralforge/core";
import { enqueuePublishFlip } from "@viralforge/core/queues";
import { createDb } from "@viralforge/db";
import { computeRenderHash, renderShort, renderThumbnail } from "@viralforge/video";
import { makeEmit, makeToolLog } from "./emit";
import type { WorkerEnv } from "./env";

/** Wires real (or fake, with VIRALFORGE_FAKE_EXTERNALS=1) dependencies from the environment. */
export async function createWorkerDeps(env: WorkerEnv) {
  const { db, close } = createDb(env.DATABASE_URL);
  const composio = createComposioPort(process.env, { proxyHandlers: [fakeElevenLabsHandler] });
  if (!env.fake) await verifySlugs(composio, SLICE1_SLUGS, SLUG_SNAPSHOT);
  await mkdir(env.DATA_DIR, { recursive: true });

  const blob = env.S3_BUCKET ? createS3BlobStore(process.env) : createFsBlobStore(join(env.DATA_DIR, "blobs"), `${env.APP_URL}/api/media/blobs`);
  const target = { redisUrl: env.REDIS_URL };

  const deps: GraphDeps = {
    db,
    composio,
    llm: createLlmPort(process.env),
    blob,
    render: { hash: computeRenderHash, short: renderShort, thumbnail: renderThumbnail },
    emit: makeEmit(db),
    now: () => new Date(),
    schedulePublicFlip: (videoId, publishAtUtc, channelId) => enqueuePublishFlip({ videoId, channelId }, new Date(publishAtUtc), target),
    userId: env.COMPOSIO_USER_ID,
    dataDir: env.DATA_DIR,
    elevenLabsAccountId: env.ELEVENLABS_CONNECTED_ACCOUNT_ID ?? "fake-eleven",
    defaultVoiceId: env.ELEVENLABS_DEFAULT_VOICE_ID ?? (env.fake ? "fake-voice" : ""),
    ...(env.YOUTUBE_READ_CONNECTED_ACCOUNT_ID ? { youtubeReadAccountId: env.YOUTUBE_READ_CONNECTED_ACCOUNT_ID } : env.fake ? { youtubeReadAccountId: "fake-goviralai" } : {}),
    toolDeps: { log: makeToolLog(db) },
  };
  const checkpointer = await createPostgresCheckpointer(env.DATABASE_URL);
  return { deps, checkpointer, close: async () => (await checkpointer.end(), await close()) };
}
