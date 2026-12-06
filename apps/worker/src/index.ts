import { Worker } from "bullmq";
import pino from "pino";
import { channels } from "@viralforge/db";
import { DEFAULT_PREFIX, enqueueGraphJob, PUBLISH_FLIP_QUEUE, redisConnection, SCHEDULE_QUEUE, syncChannelSchedule, type PublishFlipJob, type ScheduledRunJob } from "@viralforge/core/queues";
import { parseWorkerEnv } from "./env";
import { startGraphWorker } from "./graph-runner";
import { flipToPublic } from "./publish-flip";
import { startScheduledRun } from "./scheduled-run";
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
  const target = { redisUrl: env.REDIS_URL };
  const scheduleWorker = new Worker<ScheduledRunJob>(
    SCHEDULE_QUEUE,
    async (job) => {
      const result = await startScheduledRun({ db: deps.db, enqueue: (j) => enqueueGraphJob(j, target), now: () => new Date() }, job.data.channelId);
      log.info({ channelId: job.data.channelId, ...result }, "scheduled run");
      return result;
    },
    { connection: redisConnection(env.REDIS_URL), prefix: DEFAULT_PREFIX },
  );
  // Redis is not the source of truth for schedules: rebuild them from the database on every start.
  for (const c of await deps.db.select().from(channels)) {
    const n = await syncChannelSchedule(c.id, { enabled: c.scheduleEnabled, days: c.scheduleDays, times: c.scheduleTimes, timezone: c.timezone }, target);
    if (n > 0) log.info({ channel: c.handle, starts: n, timezone: c.timezone }, "schedule synced");
  }
  log.info({ fake: env.fake }, "worker ready");

  const shutdown = async () => {
    log.info("shutting down");
    await Promise.all([graphWorker.close(), flipWorker.close(), scheduleWorker.close()]);
    await close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
} catch (err) {
  log.fatal({ err }, "worker failed to start");
  process.exit(1);
}
