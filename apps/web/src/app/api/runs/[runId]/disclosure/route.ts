import { completeDisclosure } from "@viralforge/core/agents/publisher/disclosure";
import { enqueuePublishFlip } from "@viralforge/core/queues";
import { NextResponse } from "next/server";
import { z } from "zod";
import { composio } from "@/server/composio";
import { db } from "@/server/db";
import { env } from "@/server/env";

export const runtime = "nodejs";

/** The user confirms they ticked "Altered or synthetic content" in YouTube Studio; then the video may go public. */
export async function POST(req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const body = z.object({ confirmed: z.literal(true) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Confirm that the label is ticked in YouTube Studio" }, { status: 400 });
  try {
    const res = await completeDisclosure(
      {
        db,
        composio: composio(),
        userId: env.COMPOSIO_USER_ID,
        now: () => new Date(),
        schedulePublicFlip: (videoId, publishAtUtc, channelId) => enqueuePublishFlip({ videoId, channelId }, new Date(publishAtUtc), { redisUrl: env.REDIS_URL }),
      },
      runId,
    );
    return NextResponse.json(res.body, { status: res.status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't finish publishing" }, { status: 502 });
  }
}
