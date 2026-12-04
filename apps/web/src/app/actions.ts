"use server";

import { channels, runs } from "@viralforge/db";
import { enqueueGraphJob } from "@viralforge/core/queues";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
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

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const ChannelForm = z.object({
  displayName: z.string().trim().min(1),
  composioConnectedAccountId: z.string().trim(),
  voiceId: z.string().trim(),
  regionCode: z.string().trim().length(2).toUpperCase(),
  language: z.enum(["ta", "en"]),
});

export type ChannelFormState = { ok: boolean; message: string };

export async function updateChannelAction(id: string, _prev: ChannelFormState, form: FormData): Promise<ChannelFormState> {
  await requireUser();
  const parsed = ChannelForm.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const [before] = await db.select().from(channels).where(eq(channels.id, id));
  const account = parsed.data.composioConnectedAccountId || null;
  await db
    .update(channels)
    .set({
      displayName: parsed.data.displayName,
      composioConnectedAccountId: account,
      voiceId: parsed.data.voiceId || null,
      regionCode: parsed.data.regionCode,
      language: parsed.data.language,
      nicheKeywords: list(form.get("nicheKeywords")),
      bannedTopics: list(form.get("bannedTopics")),
      tonePresets: form.getAll("tonePresets").map(String),
      allowTanglish: form.get("allowTanglish") === "on",
      // A different account must be verified again before it can publish.
      ...(before && before.composioConnectedAccountId !== account ? { youtubeChannelId: null } : {}),
    })
    .where(eq(channels.id, id));
  revalidatePath("/channels");
  revalidatePath(`/channels/${id}`);
  return { ok: true, message: "Channel saved" };
}
