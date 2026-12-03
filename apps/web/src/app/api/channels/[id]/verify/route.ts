import { NextResponse } from "next/server";
import { verifyChannel } from "@/lib/verify-channel";
import { composio } from "@/server/composio";
import { db } from "@/server/db";
import { env } from "@/server/env";

export const runtime = "nodejs";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const res = await verifyChannel({ db, composio: composio(), userId: env.COMPOSIO_USER_ID }, id);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Verification failed" }, { status: 502 });
  }
}
