"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { deriveDirector, directorLog } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { useRunEvents } from "./run-events";

const STEP_LABEL: Record<string, string> = {
  start: "Start", scout: "Scout", pick: "You: pick a topic", writer: "Writer", critic: "Critic", gateA: "You: approve a script",
  voice: "Voice", render: "Render", gateB: "You: approve the video", publisher: "Publisher", end: "Finish",
};
const SHORT: Record<string, string> = { start: "Start", pick: "You", gateA: "You", gateB: "You", end: "Finish" };
const short = (s: string) => SHORT[s] ?? STEP_LABEL[s] ?? s;
const STATE_TEXT = { idle: "Standing by", conducting: "Conducting", waiting: "Waiting for you", done: "Wrapped", error: "Stopped the run" } as const;

/** The Director's side of the hub: what it just decided, the brief it sent, and its recent calls. */
export function DirectorBar() {
  const { events, status, liveIds } = useRunEvents();
  const d = deriveDirector(status, events);
  const calls = directorLog(events, 5);
  const latest = calls[0];
  const live = !!latest && liveIds.has(latest.key);
  const conducting = d.state === "conducting";

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="director" data-state={d.state}>
      <div>
        <div className={cn("text-xs font-medium", conducting ? "text-brand-fg" : d.state === "waiting" ? "text-turn" : d.state === "error" ? "text-rose-500" : "text-[var(--ink-faint)]")}>
          Director · {STATE_TEXT[d.state]}
          {d.decisions > 0 ? ` · ${d.decisions} call${d.decisions === 1 ? "" : "s"}` : ""}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={latest?.key ?? "idle"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className={cn("mt-1 text-base text-[var(--ink)] [overflow-wrap:anywhere]", live && conducting && "vf-caret")}
          >
            {d.line ?? "Start a run and the Director briefs the Scout. Every agent works only on its brief and reports back to the Director."}
          </motion.p>
        </AnimatePresence>
        {d.next && d.next !== "end" && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-soft)]">
            <ArrowRight size={12} className="text-brand-fg" />
            Next: <span className="font-medium text-[var(--ink)]">{STEP_LABEL[d.next] ?? d.next}</span>
            {d.action && d.action !== "route" && <span className="rounded-full border border-[var(--line)] px-1.5 py-px text-[10px]">{d.action}</span>}
          </p>
        )}
        {d.brief && (
          <p className="mt-2 rounded-lg border border-[color-mix(in_oklab,var(--brand)_35%,transparent)] bg-[color-mix(in_oklab,var(--brand)_8%,transparent)] px-2.5 py-1.5 text-xs text-[var(--ink-soft)]" data-testid="director-brief">
            <span className="font-medium text-brand-fg">Brief: </span>
            {d.brief}
          </p>
        )}
      </div>

      {calls.length > 1 && (
        <ol className="space-y-1.5 border-t border-[var(--line)] pt-3 text-xs" aria-label="The Director's recent calls">
          {calls.slice(1).map((c) => (
            <li key={c.key} className="flex min-w-0 items-baseline gap-2 text-[var(--ink-faint)]">
              <span className="shrink-0 tabular-nums text-[var(--ink-soft)]">
                {short(c.from)} <span aria-hidden>→</span>
                <span className="sr-only">to</span> {short(c.next)}
              </span>
              <span className="truncate">{c.line}</span>
            </li>
          ))}
        </ol>
      )}

      <p className="flex items-center gap-1.5 text-[11px] text-[var(--ink-faint)]" title="Locked in code: the Director can't skip these">
        <ShieldCheck size={13} className="shrink-0 text-emerald-500" />
        Agents only talk to the Director. It can’t skip your approvals, the channel check or the AI label.
      </p>
    </div>
  );
}
