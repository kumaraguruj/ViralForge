"use client";

import type { ChannelRow } from "@viralforge/db";
import { useActionState, useEffect, useState } from "react";
import { MAX_CTA_CHARS, renderCta } from "@viralforge/core/text/cta";
import { ScheduleSection } from "./schedule-section";
import { updateChannelAction, type ChannelFormState } from "@/app/actions";
import { Button } from "./ui/button";
import { useToast } from "./toaster";

const TONES = ["sarcastic", "deadpan", "roast", "observational", "desi-relatable", "mock-documentary"];
const input = "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-sm outline-none focus:border-brand";

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="text-sm text-[var(--ink-faint)]">{hint}</p>}
      </div>
      <div className="grid gap-5 md:grid-cols-2">{children}</div>
    </section>
  );
}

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
  const [name, setName] = useState(channel.displayName);
  const [cta, setCta] = useState(channel.closingCta);
  useEffect(() => {
    if (state.message) toast(state.message, state.ok ? "good" : "bad");
  }, [state, toast]);

  return (
    <form action={action} className="space-y-8">
      <Section title="Channel" hint="How the channel is named on screen and in every Short's sign-off.">
        <Field label="Channel name">
          <input name="displayName" value={name} onChange={(e) => setName(e.target.value)} className={input} required maxLength={60} />
        </Field>
        <Field label="YouTube handle" hint="Renaming is safe: publishing checks the verified channel, not the handle.">
          <input name="handle" defaultValue={channel.handle} className={`${input} font-mono`} required pattern="@?[A-Za-z0-9._\-]{3,30}" />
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
      </Section>

      <Section title="Topics" hint="What the Scout looks for in today's trends.">
        <Field label="Topics" hint="Comma separated, e.g. cricket, Tamil cinema, tech, office life">
          <input name="nicheKeywords" defaultValue={channel.nicheKeywords.join(", ")} className={input} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">How strictly</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { v: "prefer", label: "Prefer these topics", hint: "Matching trends come first; others fill the list" },
              { v: "only", label: "Only these topics", hint: "Trends about anything else are skipped" },
            ].map((o) => (
              <label key={o.v} className="vf-select flex cursor-pointer gap-2 rounded-lg border border-[var(--line)] p-3 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/10">
                <input type="radio" name="topicsMode" value={o.v} defaultChecked={(channel.topicsOnly ? "only" : "prefer") === o.v} className="mt-0.5 accent-brand" />
                <span>
                  <span className="block font-medium">{o.label}</span>
                  <span className="block text-xs text-[var(--ink-faint)]">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Banned topics" hint="Comma separated. Trends touching these are dropped before writing.">
          <input name="bannedTopics" defaultValue={channel.bannedTopics.join(", ")} className={input} />
        </Field>
      </Section>

      <Section title="Voice and style">
        <Field label="ElevenLabs voice id" hint="A voice for the channel's language on your own ElevenLabs connection">
          <input name="voiceId" defaultValue={channel.voiceId ?? ""} className={`${input} font-mono`} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Tone presets</legend>
          <div className="flex flex-wrap gap-2">
            {TONES.map((t) => (
              <label key={t} className="vf-select flex cursor-pointer items-center gap-2 rounded-full border border-[var(--line)] px-3 py-1 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/10">
                <input type="checkbox" name="tonePresets" value={t} defaultChecked={channel.tonePresets.includes(t)} className="accent-brand" />
                {t}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" name="allowTanglish" defaultChecked={channel.allowTanglish} className="size-4 accent-brand" />
          Allow Tanglish in scripts
        </label>
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="closingCta" className="text-sm font-medium">
            Closing call to action
          </label>
          <textarea
            id="closingCta"
            name="closingCta"
            value={cta}
            onChange={(e) => setCta(e.target.value)}
            maxLength={MAX_CTA_CHARS}
            rows={2}
            className={`${input} h-auto py-2`}
            placeholder="Comment your answer below and subscribe to {channel}!"
          />
          <span className="flex justify-between gap-3 text-xs text-[var(--ink-faint)]">
            <span>Spoken and shown at the end of every Short. Write {"{channel}"} for the channel name. Leave empty for no sign-off.</span>
            <span className="tabular-nums">
              {cta.length}/{MAX_CTA_CHARS}
            </span>
          </span>
          {cta.trim() && (
            <p className="rounded-lg border border-[var(--line)] bg-[var(--surface-strong)] px-3 py-2 text-sm" data-testid="cta-preview">
              <span className="text-[var(--ink-faint)]">Every Short ends with: </span>
              {renderCta(cta, name || channel.displayName)}
            </p>
          )}
        </div>
      </Section>

      <ScheduleSection channel={channel} />

      <Section title="Publishing">
        <Field label="Composio connected account id" hint="From the Composio dashboard, under the connected YouTube account. Changing it requires verifying again.">
          <input name="composioConnectedAccountId" defaultValue={channel.composioConnectedAccountId ?? ""} className={`${input} font-mono`} placeholder="ca_…" />
        </Field>
        <p className="self-end text-sm text-[var(--ink-faint)]">Autopilot is off: every script and every video waits for you.</p>
      </Section>

      <Button variant="primary" disabled={pending}>
        {pending ? "Saving…" : "Save channel"}
      </Button>
    </form>
  );
}
