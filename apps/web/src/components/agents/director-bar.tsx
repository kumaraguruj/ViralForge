"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Crown, ShieldCheck } from "lucide-react";
import { deriveDirector } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { AGENT_META } from "./meta";
import { useRunEvents } from "./run-events";

const NEXT_LABEL: Record<string, string> = {
  scout: "Scout", pick: "You: pick a topic", creator: "Writer", gateA: "You: approve a script", producer: "Voice + Render",
  gateB: "You: approve the video", publisher: "Publisher", end: "Finish",
};
const STATE_TEXT = { idle: "Standing by", conducting: "Conducting", waiting: "Waiting for you", done: "Wrapped", error: "Stopped the run" } as const;

/** The Director above its crew: its latest call, where it sent the run, and the guardrails it can't cross. */
export function DirectorBar() {
  const { events, status, liveIds } = useRunEvents();
  const d = deriveDirector(status, events);
  const last = [...events].reverse().find((e) => e.agent === "director");
  const live = !!last?.id && liveIds.has(last.id);
  const conducting = d.state === "conducting";

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center" data-testid="director" data-state={d.state}>
      <div className="flex items-center gap-3">
        <span className="relative grid size-12 shrink-0 place-items-center rounded-full" style={{ ["--agent" as string]: "var(--brand)" } as Record<string, string>}>
          {conducting && <span className="vf-spin-ring absolute inset-[-3px] rounded-full" />}
          {d.state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
          <span className="grid size-full place-items-center rounded-full border border-[color-mix(in_oklab,var(--brand)_45%,transparent)] bg-[color-mix(in_oklab,var(--brand)_14%,transparent)]">
            <Crown size={22} className="text-brand-fg" />
          </span>
        </span>
        <div className="min-w-0 sm:w-36">
          <div className="font-semibold leading-tight">{AGENT_META.director.name}</div>
          <div className={cn("text-xs", conducting ? "text-brand-fg" : d.state === "waiting" ? "text-turn" : d.state === "error" ? "text-rose-500" : "text-[var(--ink-faint)]")}>
            {STATE_TEXT[d.state]}
            {d.decisions > 0 ? ` · ${d.decisions} call${d.decisions === 1 ? "" : "s"}` : ""}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={last?.id ?? d.line ?? "idle"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className={cn("text-sm text-[var(--ink)] [overflow-wrap:anywhere]", live && conducting && "vf-caret")}
          >
            {d.line ?? "Start a run and I'll brief the Scout, hand work between the crew, and stop at each of your approvals."}
          </motion.p>
        </AnimatePresence>
        {d.next && d.next !== "end" && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--ink-soft)]">
            <ArrowRight size={12} className="text-brand-fg" />
            Next: <span className="font-medium text-[var(--ink)]">{NEXT_LABEL[d.next] ?? d.next}</span>
            {d.action && d.action !== "route" && <span className="rounded-full border border-[var(--line)] px-1.5 py-px text-[10px]">{d.action}</span>}
          </p>
        )}
      </div>

      <p className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--ink-faint)]" title="Locked in code: the Director can't skip these">
        <ShieldCheck size={13} className="text-emerald-500" />
        Can’t skip your approvals, the channel check or the AI label
      </p>
    </div>
  );
}
