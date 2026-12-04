import { Queue } from "bullmq";
import type { ResumeValue } from "./graph";

export const GRAPH_QUEUE = "graph";
export const PUBLISH_FLIP_QUEUE = "publish-flip";
export const DEFAULT_PREFIX = "viralforge";

export type GraphJob =
  | { kind: "start"; runId: string; channelId: string; selectedCandidateId?: string }
  | { kind: "resume"; runId: string; resume: ResumeValue }
  | { kind: "retry"; runId: string };

export type PublishFlipJob = { videoId: string; channelId: string };

export type QueueTarget = { redisUrl: string; prefix?: string };

/** ioredis options from a redis:// URL; BullMQ workers require maxRetriesPerRequest: null. */
export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
    ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    ...(u.pathname.length > 1 ? { db: Number(u.pathname.slice(1)) } : {}),
    ...(u.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

const queues = new Map<string, Queue>();

function queueFor(name: string, target: QueueTarget): Queue {
  const prefix = target.prefix ?? DEFAULT_PREFIX;
  const key = `${target.redisUrl}|${prefix}|${name}`;
  let q = queues.get(key);
  if (!q) {
    q = new Queue(name, { connection: redisConnection(target.redisUrl), prefix });
    queues.set(key, q);
  }
  return q;
}

/**
 * Graph jobs retry only while their run is locked by another job (the worker throws UnrecoverableError for
 * everything else, and the run waits for the Resume button).
 */
export async function enqueueGraphJob(job: GraphJob, target: QueueTarget): Promise<string> {
  const added = await queueFor(GRAPH_QUEUE, target).add(job.kind, job, {
    jobId: `${job.runId}:${job.kind}:${Date.now()}`,
    attempts: 12,
    backoff: { type: "custom" },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  });
  return added.id ?? "";
}

export async function enqueuePublishFlip(job: PublishFlipJob, publishAt: Date, target: QueueTarget): Promise<void> {
  await queueFor(PUBLISH_FLIP_QUEUE, target).add("flip", job, {
    jobId: `flip:${job.videoId}`,
    delay: Math.max(0, publishAt.getTime() - Date.now()),
    attempts: 5,
    backoff: { type: "exponential", delay: 60_000 },
  });
}

export async function closeQueues(): Promise<void> {
  await Promise.all([...queues.values()].map((q) => q.close()));
  queues.clear();
}
