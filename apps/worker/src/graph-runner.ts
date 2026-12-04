import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { buildGraph, resumeRun, retryRun, runSnapshot, startRun, type GraphDeps } from "@viralforge/core";
import { DEFAULT_PREFIX, GRAPH_QUEUE, redisConnection, type GraphJob } from "@viralforge/core/queues";

/** Short TTL + heartbeat: a crashed worker's lock frees itself within two minutes. */
export const RUN_LOCK_TTL_MS = 2 * 60_000;
export const RUN_LOCK_HEARTBEAT_MS = 30_000;

const UNLOCK_IF_OWNER = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;
const EXTEND_IF_OWNER = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end`;

export class RunLockedError extends Error {
  override readonly name = "RunLockedError";
  constructor(readonly runId: string) {
    super(`Run ${runId} is already being processed; try again when it finishes`);
  }
}

export type RunningWorker = {
  prefix: string;
  snapshot: (runId: string) => ReturnType<typeof runSnapshot>;
  lockRun: (runId: string, owner: string) => Promise<boolean>;
  unlockRun: (runId: string, owner: string) => Promise<void>;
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
  lockTtlMs?: number;
  heartbeatMs?: number;
  /** Base delay between retries of a job that found its run locked (exponential). */
  retryDelayMs?: number;
}): Promise<RunningWorker> {
  const ttl = opts.lockTtlMs ?? RUN_LOCK_TTL_MS;
  const heartbeat = opts.heartbeatMs ?? RUN_LOCK_HEARTBEAT_MS;
  const prefix = opts.queuePrefix ?? DEFAULT_PREFIX;
  const graph = buildGraph(opts.deps, opts.checkpointer);
  const redis = new Redis(redisConnection(opts.redisUrl));
  const lockKey = (runId: string) => `${prefix}:run-lock:${runId}`;
  const lockRun = async (runId: string, owner: string) => (await redis.set(lockKey(runId), owner, "PX", ttl, "NX")) === "OK";
  const unlockRun = async (runId: string, owner: string) => void (await redis.eval(UNLOCK_IF_OWNER, 1, lockKey(runId), owner));
  const extendLock = async (runId: string, owner: string) => void (await redis.eval(EXTEND_IF_OWNER, 1, lockKey(runId), owner, String(ttl)));

  const worker = new Worker<GraphJob>(
    GRAPH_QUEUE,
    async (job) => {
      const data = job.data;
      const owner = `${job.id}:${job.attemptsMade}`;
      // Locked by another job (or a crashed worker whose lock hasn't expired yet): retried with backoff.
      if (!(await lockRun(data.runId, owner))) throw new RunLockedError(data.runId);
      const timer = setInterval(() => void extendLock(data.runId, owner).catch(() => {}), heartbeat);
      try {
        if (data.kind === "start") await startRun(graph, data, opts.deps.db);
        else if (data.kind === "resume") await resumeRun(graph, data.runId, data.resume);
        else await retryRun(graph, data.runId);
      } catch (err) {
        // The graph already marked the run failed/blocked; re-running the job would replay the same step.
        throw new UnrecoverableError(err instanceof Error ? err.message : String(err));
      } finally {
        clearInterval(timer);
        await unlockRun(data.runId, owner);
      }
    },
    {
      connection: redisConnection(opts.redisUrl),
      prefix,
      concurrency: opts.concurrency ?? 4,
      settings: { backoffStrategy: (attemptsMade: number) => (opts.retryDelayMs ?? 2000) * 2 ** Math.min(attemptsMade - 1, 6) },
    },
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
