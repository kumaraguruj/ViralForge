"use client";

import type { ChannelRow } from "@viralforge/db";
import { useActionState, useEffect } from "react";
import { updateChannelAction, type ChannelFormState } from "@/app/actions";
import { Button } from "./ui/button";
import { useToast } from "./toaster";

const TONES = ["sarcastic", "deadpan", "roast", "observational", "desi-relatable", "mock-documentary"];
const input = "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-sm outline-none focus:border-violet-400";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-[var(--ink-faint)]">{hint}</span>}
    </label>
  );
}

type FormChannel = Omit<ChannelRow, "createdAt" | "updatedAt" | "deletedAt"> & Record<string, unknown>;

export function ChannelForm({ channel }: { channel: FormChannel }) {
  const [state, action, pending] = useActionState<ChannelFormState, FormData>(updateChannelAction.bind(null, channel.id), { ok: false, message: "" });
  const toast = useToast();
  useEffect(() => {
    if (state.message) toast(state.message, state.ok ? "good" : "bad");
  }, [state, toast]);

  return (
    <form action={action} className="grid gap-5 md:grid-cols-2">
      <Field label="Display name">
        <input name="displayName" defaultValue={channel.displayName} className={input} required />
      </Field>
      <Field label="Composio connected account id" hint="From the Composio dashboard, under the connected YouTube account. Changing it requires verifying again.">
        <input name="composioConnectedAccountId" defaultValue={channel.composioConnectedAccountId ?? ""} className={`${input} font-mono`} placeholder="ca_…" />
      </Field>
      <Field label="Language">
        <select name="language" defaultValue={channel.language} className={input}>
          <option value="ta">Tamil</option>
          <option value="en">English</option>
        </select>
      </Field>
      <Field label="Region" hint="Two-letter code for YouTube trending, e.g. IN">
        <input name="regionCode" defaultValue={channel.regionCode} className={input} maxLength={2} />
      </Field>
      <Field label="ElevenLabs voice id" hint="A Tamil-capable voice on your own ElevenLabs connection">
        <input name="voiceId" defaultValue={channel.voiceId ?? ""} className={`${input} font-mono`} />
      </Field>
      <Field label="Niche keywords" hint="Comma separated">
        <input name="nicheKeywords" defaultValue={channel.nicheKeywords.join(", ")} className={input} />
      </Field>
      <Field label="Banned topics" hint="Comma separated. Topics touching these are dropped before writing.">
        <input name="bannedTopics" defaultValue={channel.bannedTopics.join(", ")} className={input} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Tone presets</legend>
        <div className="flex flex-wrap gap-2">
          {TONES.map((t) => (
            <label key={t} className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--line)] px-3 py-1 text-sm has-[:checked]:border-violet-400 has-[:checked]:bg-violet-500/10">
              <input type="checkbox" name="tonePresets" value={t} defaultChecked={channel.tonePresets.includes(t)} className="accent-violet-500" />
              {t}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" name="allowTanglish" defaultChecked={channel.allowTanglish} className="size-4 accent-violet-500" />
        Allow Tanglish in scripts
      </label>
      <p className="text-sm text-[var(--ink-faint)] md:col-span-2">Autopilot is off for this slice: every script and every video waits for you.</p>
      <div className="md:col-span-2">
        <Button variant="primary" disabled={pending}>{pending ? "Saving…" : "Save channel"}</Button>
      </div>
    </form>
  );
}
