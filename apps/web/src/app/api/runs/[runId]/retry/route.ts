import { runs } from "@viralforge/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { enqueue } from "@/server/queue";

export const runtime = "nodejs";

/** "Resume": re-runs the failed step from the last checkpoint. */
export async function POST(_req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const claimed = await db.update(runs).set({ error: null }).where(and(eq(runs.id, runId), eq(runs.status, "failed"))).returning({ id: runs.id });
  if (claimed.length === 0) return NextResponse.json({ error: "Only a failed run can be resumed" }, { status: 409 });
  await enqueue({ kind: "retry", runId });
  return NextResponse.json({ ok: true }, { status: 202 });
}
