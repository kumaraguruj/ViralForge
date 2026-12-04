"use client";

import { motion } from "framer-motion";
import { useMemo } from "react";
import { buildTimeline } from "@/lib/agents";
import { AGENT_META } from "./meta";
import { useRunEvents } from "./run-events";

const dur = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`);

/** Where the time and money went: one bar per agent on a shared clock. */
export function RunTimeline() {
  const { events } = useRunEvents();
  const tl = useMemo(() => buildTimeline(events), [events]);
  const origin = tl.segments[0]?.startMs ?? 0;
  const span = Math.max(1, tl.totalMs);
  const tools = tl.segments.reduce((a, s) => a + s.toolCalls, 0);

  return (
    <div>
      <h2 className="mb-4 font-semibold">Run timeline</h2>
      <dl className="mb-5 grid grid-cols-3 gap-2 text-center">
        {[
          ["Elapsed", dur(tl.totalMs)],
          ["Claude cost", `$${tl.totalCostUsd.toFixed(3)}`],
          ["Tool calls", String(tools)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-[var(--line)] px-2 py-2">
            <dd className="text-base font-semibold tabular-nums">{v}</dd>
            <dt className="text-[11px] text-[var(--ink-faint)]">{k}</dt>
          </div>
        ))}
      </dl>
      {tl.segments.length === 0 ? (
        <p className="text-sm text-[var(--ink-soft)]">Steps appear here as agents start working.</p>
      ) : (
        <ol className="space-y-3">
          {tl.segments.map((s, i) => {
            const m = AGENT_META[s.agent];
            const left = ((s.startMs - origin) / span) * 100;
            const width = Math.max(2, (s.durationMs / span) * 100);
            return (
              <li key={s.agent}>
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium"><m.Icon size={12} style={{ color: m.color }} />{m.name}</span>
                  <span className="font-mono text-[var(--ink-faint)]">
                    {dur(s.durationMs)}
                    {s.tokens > 0 ? ` · ${s.tokens.toLocaleString("en-IN")} tok` : ""}
                    {s.costUsd > 0 ? ` · $${s.costUsd.toFixed(4)}` : ""}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-[var(--line)]">
                  <motion.div
                    className="absolute top-0 h-full rounded-full"
                    style={{ left: `${left}%`, background: m.color }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(width, 100 - left)}%` }}
                    transition={{ delay: i * 0.06, type: "spring", stiffness: 60, damping: 16 }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
