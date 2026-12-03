import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { buildGraph, resumeRun, retryRun, runSnapshot, startRun, type GraphDeps } from "@viralforge/core";
import { DEFAULT_PREFIX, GRAPH_QUEUE, redisConnection, type GraphJob } from "@viralforge/core/queues";

export const RUN_LOCK_TTL_MS = 10 * 60_000;

export class RunLockedError extends Error {
  override readonly name = "RunLockedError";
  constructor(readonly runId: string) {
    super(`Run ${runId} is already being processed; try again when it finishes`);
  }
}

export type RunningWorker = {
  prefix: string;
  snapshot: (runId: string) => ReturnType<typeof runSnapshot>;
  lockRun: (runId: string) => Promise<boolean>;
  unlockRun: (runId: string) => Promise<void>;
  close: () => Promise<void>;
};

/**
 * Executes graph jobs. Jobs for different runs run in parallel; a Redis lock keeps one job per run at a time,
 * so two quick clicks can't race the same checkpoint.
 */
export async function startGraphWorker(opts: {
  deps: GraphDeps;
  checkpointer: BaseCheckpointSaver;
  redisUrl: string;
  queuePrefix?: string;
  concurrency?: number;
}): Promise<RunningWorker> {
  const prefix = opts.queuePrefix ?? DEFAULT_PREFIX;
  const graph = buildGraph(opts.deps, opts.checkpointer);
  const redis = new Redis(redisConnection(opts.redisUrl));
  const lockKey = (runId: string) => `${prefix}:run-lock:${runId}`;
  const lockRun = async (runId: string) => (await redis.set(lockKey(runId), "1", "PX", RUN_LOCK_TTL_MS, "NX")) === "OK";
  const unlockRun = async (runId: string) => void (await redis.del(lockKey(runId)));

  const worker = new Worker<GraphJob>(
    GRAPH_QUEUE,
    async (job) => {
      const data = job.data;
      if (!(await lockRun(data.runId))) throw new RunLockedError(data.runId);
      try {
        if (data.kind === "start") await startRun(graph, data, opts.deps.db);
        else if (data.kind === "resume") await resumeRun(graph, data.runId, data.resume);
        else await retryRun(graph, data.runId);
      } finally {
        await unlockRun(data.runId);
      }
    },
    { connection: redisConnection(opts.redisUrl), prefix, concurrency: opts.concurrency ?? 4 },
  );
  await worker.waitUntilReady();

  return {
    prefix,
    snapshot: (runId) => runSnapshot(graph, runId),
    lockRun,
    unlockRun,
    close: async () => {
      await worker.close();
      redis.disconnect();
    },
  };
}
