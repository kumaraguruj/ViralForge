"use server";

import { channels, runs } from "@viralforge/db";
import { enqueueGraphJob } from "@viralforge/core/queues";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { parseChannelForm } from "@/lib/channel-form";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/server/db";
import { env } from "@/server/env";

async function requireUser() {
  const session = await auth();
  if (!session?.user) throw new Error("Sign in first");
}

export async function startRunAction(channelId: string): Promise<void> {
  await requireUser();
  const [run] = await db.insert(runs).values({ channelId, status: "scouting" }).returning();
  if (!run) throw new Error("Could not create the run");
  await enqueueGraphJob({ kind: "start", runId: run.id, channelId }, { redisUrl: env.REDIS_URL });
  revalidatePath("/");
  redirect(`/inbox/${run.id}`);
}

export type ChannelFormState = { ok: boolean; message: string };

export async function updateChannelAction(id: string, _prev: ChannelFormState, form: FormData): Promise<ChannelFormState> {
  await requireUser();
  const parsed = parseChannelForm(form);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const settings = parsed.data;
  const [before] = await db.select().from(channels).where(eq(channels.id, id));
  if (!before) return { ok: false, message: "That channel no longer exists" };
  try {
    await db
      .update(channels)
      .set({
        ...settings,
        // A different account must be verified again before it can publish. Renaming never resets it: publishing
        // checks the verified YouTube channel ID, not the handle.
        ...(before.composioConnectedAccountId !== settings.composioConnectedAccountId ? { youtubeChannelId: null } : {}),
      })
      .where(eq(channels.id, id));
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return { ok: false, message: `Another channel already uses ${settings.handle}` };
    throw err;
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Channel saved" };
}
