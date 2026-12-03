import "server-only";
import { enqueueGraphJob, type GraphJob } from "@viralforge/core/queues";
import { env } from "./env";

export const enqueue = (job: GraphJob) => enqueueGraphJob(job, { redisUrl: env.REDIS_URL });
