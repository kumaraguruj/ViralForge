"use client";

import { motion } from "framer-motion";
import type { RunStatus } from "@viralforge/db";
import { cn } from "@/lib/cn";

const STEPS = [
  { key: "scout", label: "Scout" },
  { key: "pick", label: "Pick topic" },
  { key: "creator", label: "Write" },
  { key: "gateA", label: "Script OK" },
  { key: "producer", label: "Voice + render" },
  { key: "gateB", label: "Video OK" },
  { key: "publisher", label: "Upload" },
] as const;

const POSITION: Record<RunStatus, number> = {
  scouting: 0, awaiting_pick: 1, drafting: 2, awaiting_gate_a: 3, producing: 4, awaiting_gate_b: 5, publishing: 6,
  done: 7, failed: -1, blocked: -1, rejected: -1,
};

/** The run as a lit rail: done steps glow, the current one pulses, gates read as "waiting for you". */
export function PipelineRail({ status, failedAt }: { status: RunStatus | null; failedAt?: number }) {
  const pos = status ? POSITION[status] : -2;
  const current = pos >= 0 ? pos : (failedAt ?? -1);
  const progress = Math.max(0, Math.min(1, (pos >= 0 ? pos : current) / (STEPS.length - 1)));
  return (
    <div className="relative" aria-label="Pipeline progress">
      <div className="absolute left-4 right-4 top-[15px] h-0.5 rounded-full bg-[var(--line)]" />
      <motion.div
        className="accent-gradient absolute left-4 top-[15px] h-0.5 rounded-full shadow-[0_0_16px_rgba(236,72,153,0.7)]"
        initial={false}
        animate={{ width: `calc((100% - 2rem) * ${progress})` }}
        transition={{ type: "spring", stiffness: 80, damping: 20 }}
      />
      <ol className="relative grid grid-cols-7 gap-1">
        {STEPS.map((s, i) => {
          const done = pos > i || status === "done";
          const active = pos === i;
          const failed = pos < 0 && status && status !== "rejected" && i === current;
          const gate = s.key === "pick" || s.key === "gateA" || s.key === "gateB";
          return (
            <li key={s.key} className="flex flex-col items-center gap-2 text-center">
              <span
                className={cn(
                  "relative grid size-8 place-items-center rounded-full border text-xs font-semibold transition",
                  done && "accent-gradient border-transparent text-white",
                  active && "border-pink-400 bg-[var(--surface-strong)] text-[var(--ink)]",
                  failed && "border-rose-500 bg-rose-500/15 text-rose-400",
                  !done && !active && !failed && "border-[var(--line)] bg-[var(--surface-strong)] text-[var(--ink-faint)]",
                )}
              >
                {active && <span className="absolute inset-0 animate-ping rounded-full border border-pink-400/60" />}
                {i + 1}
              </span>
              <span className={cn("text-[11px] leading-tight sm:text-xs", active ? "text-[var(--ink)]" : "text-[var(--ink-soft)]")}>
                {s.label}
                {active && gate && <span className="mt-0.5 block text-pink-500 dark:text-pink-300">waiting for you</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
