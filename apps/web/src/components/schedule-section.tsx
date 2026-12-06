"use client";

import { Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { MAX_SCHEDULE_TIMES, nextRuns } from "@viralforge/core/schedule";
import type { ChannelRow } from "@viralforge/db";
import { formatRun } from "@/lib/schedule-summary";

// Monday first, as people read a week; values are cron days (0 = Sunday).
const DAYS = [
  { v: 1, label: "Mon" },
  { v: 2, label: "Tue" },
  { v: 3, label: "Wed" },
  { v: 4, label: "Thu" },
  { v: 5, label: "Fri" },
  { v: 6, label: "Sat" },
  { v: 0, label: "Sun" },
];

const input =
  "h-10 rounded-lg border border-[var(--line)] bg-[var(--surface-strong)] px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/30";

function zones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
}


/** When the channel starts runs on its own. Each run still waits for your pick and both approvals. */
export function ScheduleSection({ channel }: { channel: Pick<ChannelRow, "scheduleEnabled" | "scheduleDays" | "scheduleTimes" | "timezone"> }) {
  const [enabled, setEnabled] = useState(channel.scheduleEnabled);
  const [days, setDays] = useState<number[]>(channel.scheduleDays);
  // Each field keeps a stable id; only fields added after load get the entrance, so nothing animates on page load.
  const [times, setTimes] = useState<{ id: number; value: string; added: boolean }[]>(() =>
    (channel.scheduleTimes.length ? channel.scheduleTimes : ["08:00"]).map((value, id) => ({ id, value, added: false })),
  );
  const [timezone, setTimezone] = useState(channel.timezone);
  const allZones = useMemo(() => zones(channel.timezone), [channel.timezone]);
  const upcoming = enabled ? nextRuns({ enabled, days, times: times.map((t) => t.value).filter(Boolean), timezone }, new Date(), 3) : [];

  return (
    <section id="schedule" className="scroll-mt-6 space-y-4" data-testid="schedule-section">
      <div>
        <h2 className="text-base font-semibold">Schedule</h2>
        <p className="text-sm text-[var(--ink-faint)]">Start runs on their own. Each one still waits for your topic pick and both approvals.</p>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" name="scheduleEnabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="size-4 accent-brand" />
        Start runs automatically
      </label>

      <div className={`grid gap-5 transition-opacity duration-200 ease-[var(--ease-out)] md:grid-cols-2 ${enabled ? "" : "opacity-60"}`}>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Days</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d) => (
              <label key={d.v} className="vf-select flex cursor-pointer items-center rounded-full border border-[var(--line)] px-3 py-1 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/50">
                <input
                  type="checkbox"
                  name="scheduleDays"
                  value={d.v}
                  checked={days.includes(d.v)}
                  onChange={(e) => setDays((cur) => (e.target.checked ? [...cur, d.v] : cur.filter((x) => x !== d.v)))}
                  className="sr-only"
                />
                {d.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <label htmlFor="timezone" className="text-sm font-medium">
            Time zone
          </label>
          <select id="timezone" name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={`${input} w-full`}>
            {allZones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          <span className="block text-xs text-[var(--ink-faint)]">Also used for Gate B&apos;s scheduled publish time.</span>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Start times</legend>
          <div className="flex flex-wrap items-center gap-2">
            {times.map((t, i) => (
              <span key={t.id} className={`flex items-center gap-1 ${t.added ? "vf-enter" : ""}`}>
                <input
                  type="time"
                  name="scheduleTimes"
                  value={t.value}
                  aria-label={`Start time ${i + 1}`}
                  onChange={(e) => setTimes((cur) => cur.map((x) => (x.id === t.id ? { ...x, value: e.target.value } : x)))}
                  className={input}
                />
                {times.length > 1 && (
                  <button type="button" aria-label={`Remove start time ${i + 1}`} onClick={() => setTimes((cur) => cur.filter((x) => x.id !== t.id))} className="grid size-8 place-items-center rounded-lg text-[var(--ink-faint)] hover:text-[var(--ink)]">
                    <X size={14} />
                  </button>
                )}
              </span>
            ))}
            {times.length < MAX_SCHEDULE_TIMES && (
              <button type="button" onClick={() => setTimes((cur) => [...cur, { id: Math.max(-1, ...cur.map((x) => x.id)) + 1, value: "", added: true }])} className="flex h-10 items-center gap-1 rounded-lg border border-dashed border-[var(--line)] px-3 text-sm text-[var(--ink-soft)] hover:text-[var(--ink)]">
                <Plus size={14} /> Add time
              </button>
            )}
          </div>
        </fieldset>

        <div className="self-end text-sm" data-testid="schedule-preview" aria-live="polite">
          {enabled ? (
            upcoming.length ? (
              <>
                <span className="text-[var(--ink-faint)]">Next runs: </span>
                {upcoming.map((d) => formatRun(d, timezone)).join(" · ")}
              </>
            ) : (
              <span className="text-[var(--ink-faint)]">Pick at least one day and one start time.</span>
            )
          ) : (
            <span className="text-[var(--ink-faint)]">Runs start only when you press Find trends now.</span>
          )}
        </div>
      </div>
      <p className="text-xs text-[var(--ink-faint)]">If a run is still waiting for you at the next start time, that start is skipped so approvals don&apos;t pile up.</p>
    </section>
  );
}
