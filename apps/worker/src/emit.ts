import { activity, toolCalls, type Db } from "@viralforge/db";
import { agentForSlug, type ActivityEvent, type ToolCallLog } from "@viralforge/core";
import { sql } from "drizzle-orm";

/** Persists the event and fans it out with NOTIFY so the web app's SSE route can stream it. */
export function makeEmit(db: Db) {
  return async (e: ActivityEvent): Promise<void> => {
    const [row] = await db
      .insert(activity)
      .values({
        runId: e.runId,
        node: e.node,
        agent: e.agent ?? null,
        kind: e.kind,
        message: e.message,
        latencyMs: e.latencyMs ?? null,
        costUsd: e.costUsd === undefined ? null : e.costUsd.toFixed(6),
        detail: e.detail ?? null,
      })
      .returning();
    const payload = JSON.stringify({ ...e, id: row?.id, createdAt: row?.createdAt });
    // NOTIFY payloads are capped at 8000 bytes; the UI refetches anything it needs in full.
    await db.execute(sql`SELECT pg_notify('activity', ${payload.length < 7900 ? payload : JSON.stringify({ ...e, detail: undefined, id: row?.id, createdAt: row?.createdAt })})`);
  };
}

/** Records every Composio call and shows it in the thought stream under the agent that made it. */
export function makeToolLog(db: Db) {
  const emit = makeEmit(db);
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
    if (!log.runId) return;
    await emit({
      runId: log.runId,
      node: "composio",
      agent: agentForSlug(log.slug),
      kind: "tool",
      message: log.status === "ok" ? log.slug : `${log.slug} failed: ${log.error ?? "error"}`,
      latencyMs: log.latencyMs,
      detail: { tool: log.slug, attempt: log.attempt, status: log.status },
    });
  };
}
