import { NextResponse } from "next/server";
import { handleResume } from "@/lib/resume";
import { db } from "@/server/db";
import { enqueue } from "@/server/queue";

export const runtime = "nodejs";

export async function POST(req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const body: unknown = await req.json().catch(() => null);
  const res = await handleResume({ db, enqueue, now: () => new Date() }, runId, body);
  return NextResponse.json(res.body, { status: res.status });
}
