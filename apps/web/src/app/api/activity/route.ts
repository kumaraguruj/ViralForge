import pg from "pg";
import { createActivityStream } from "@/lib/activity-stream";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: Request): Response {
  const runId = new URL(req.url).searchParams.get("runId");
  const stream = createActivityStream({
    connect: async () => {
      const c = new pg.Client({ connectionString: env.DATABASE_URL });
      await c.connect();
      return c;
    },
    runId,
    signal: req.signal,
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
