import { Worker } from "bullmq";
import pino from "pino";
import { DEFAULT_PREFIX, PUBLISH_FLIP_QUEUE, redisConnection, type PublishFlipJob } from "@viralforge/core/queues";
import { parseWorkerEnv } from "./env";
import { startGraphWorker } from "./graph-runner";
import { flipToPublic } from "./publish-flip";
import { createWorkerDeps } from "./startup";

const log = pino({ name: "viralforge-worker" });

try {
  const env = parseWorkerEnv(process.env);
  const { deps, checkpointer, close } = await createWorkerDeps(env);
  const graphWorker = await startGraphWorker({ deps, checkpointer, redisUrl: env.REDIS_URL });
  const flipWorker = new Worker<PublishFlipJob>(PUBLISH_FLIP_QUEUE, (job) => flipToPublic({ db: deps.db, composio: deps.composio, userId: deps.userId }, job.data), {
    connection: redisConnection(env.REDIS_URL),
    prefix: DEFAULT_PREFIX,
  });
  log.info({ fake: env.fake }, "worker ready");

  const shutdown = async () => {
    log.info("shutting down");
    await Promise.all([graphWorker.close(), flipWorker.close()]);
    await close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
} catch (err) {
  log.fatal({ err }, "worker failed to start");
  process.exit(1);
}
