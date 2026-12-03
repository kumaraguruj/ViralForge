import { channels, runs } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { enqueue } from "@/server/queue";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const parsed = z.object({ channelId: z.uuid() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "channelId is required" }, { status: 400 });
  const [channel] = await db.select().from(channels).where(eq(channels.id, parsed.data.channelId));
  if (!channel) return NextResponse.json({ error: "Channel not found" }, { status: 404 });
  const [run] = await db.insert(runs).values({ channelId: channel.id, status: "scouting" }).returning();
  await enqueue({ kind: "start", runId: run!.id, channelId: channel.id });
  return NextResponse.json({ runId: run!.id }, { status: 201 });
}
