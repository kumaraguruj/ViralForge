import { runs } from "@viralforge/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { canResume } from "@/lib/retry";
import { db } from "@/server/db";
import { enqueue } from "@/server/queue";

export const runtime = "nodejs";

/** "Resume": re-runs the interrupted step from the last checkpoint. */
export async function POST(_req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run || !canResume(run, new Date())) return NextResponse.json({ error: "This run can't be resumed right now" }, { status: 409 });
  // Claim by touching the row (status unchanged) so a double click sees a fresh updatedAt.
  const claimed = await db.update(runs).set({ error: null }).where(and(eq(runs.id, runId), eq(runs.updatedAt, run.updatedAt))).returning({ id: runs.id });
  if (claimed.length === 0) return NextResponse.json({ error: "Already resuming" }, { status: 409 });
  await enqueue({ kind: "retry", runId });
  return NextResponse.json({ ok: true }, { status: 202 });
}
