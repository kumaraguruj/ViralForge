import { activity, toolCalls, type Db } from "@viralforge/db";
import type { ActivityEvent, ToolCallLog } from "@viralforge/core";
import { sql } from "drizzle-orm";

/** Persists the event and fans it out with NOTIFY so the web app's SSE route can stream it. */
export function makeEmit(db: Db) {
  return async (e: ActivityEvent): Promise<void> => {
    const [row] = await db
      .insert(activity)
      .values({
        runId: e.runId,
        node: e.node,
        kind: e.kind,
        message: e.message,
        latencyMs: e.latencyMs ?? null,
        costUsd: e.costUsd === undefined ? null : e.costUsd.toFixed(6),
      })
      .returning();
    const payload = JSON.stringify({ ...e, id: row?.id, createdAt: row?.createdAt });
    await db.execute(sql`SELECT pg_notify('activity', ${payload})`);
  };
}

export function makeToolLog(db: Db) {
  return async (log: ToolCallLog): Promise<void> => {
    await db.insert(toolCalls).values({
      runId: log.runId,
      slug: log.slug,
      argsHash: log.argsHash,
      connectedAccountId: log.connectedAccountId,
      attempt: log.attempt,
      latencyMs: log.latencyMs,
      status: log.status,
      error: log.error,
    });
  };
}
