"use client";

import type { TrendCandidate } from "@viralforge/core/schemas/index";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { radarPoint } from "@/lib/ui-helpers";
import { Button } from "../ui/button";
import { useResume } from "./use-resume";

const SIZE = 280;
const R = SIZE / 2;
const compact = (n?: number) => (n === undefined ? "—" : new Intl.NumberFormat("en-IN", { notation: "compact" }).format(n));

/** The Scout's view: strongest topics near the centre; hover to inspect, click to pick one; the Director briefs the Writer. */
export function TrendRadar({ runId, candidates, canPick }: { runId: string; candidates: TrendCandidate[]; canPick: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const { send, pending } = useResume(runId);
  const top = Math.max(...candidates.map((c) => c.viralScore), 0.0001);
  const bottom = Math.min(...candidates.map((c) => c.viralScore));
  const maxViews = Math.max(...candidates.map((c) => c.metrics.views ?? 1), 10);
  const h = hover === null ? null : candidates[hover];

  return (
    <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
      <div className="relative mx-auto" style={{ width: SIZE, height: SIZE }}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0" aria-hidden>
          <defs>
            <radialGradient id="vf-radar-bg">
              <stop offset="0%" style={{ stopColor: "var(--ag-scout)" }} stopOpacity="0.14" />
              <stop offset="100%" style={{ stopColor: "var(--ag-scout)" }} stopOpacity="0" />
            </radialGradient>
            <linearGradient id="vf-sweep" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" style={{ stopColor: "var(--ag-scout)" }} stopOpacity="0" />
              <stop offset="100%" style={{ stopColor: "var(--ag-scout)" }} stopOpacity="0.35" />
            </linearGradient>
          </defs>
          <circle cx={R} cy={R} r={R - 1} fill="url(#vf-radar-bg)" stroke="var(--line)" />
          {[0.25, 0.5, 0.75].map((f) => (
            <circle key={f} cx={R} cy={R} r={(R - 1) * f} fill="none" stroke="var(--line)" strokeDasharray="2 4" />
          ))}
          <line x1={R} y1="0" x2={R} y2={SIZE} stroke="var(--line)" />
          <line x1="0" y1={R} x2={SIZE} y2={R} stroke="var(--line)" />
        </svg>
        <div className="absolute inset-0 origin-center" style={{ animation: "vf-sweep 4s linear infinite" }} aria-hidden>
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full">
            <path d={`M${R},${R} L${SIZE},${R} A${R},${R} 0 0,0 ${R + R * Math.cos(-Math.PI / 5)},${R + R * Math.sin(-Math.PI / 5)} Z`} fill="url(#vf-sweep)" />
          </svg>
        </div>
        {candidates.map((c, i) => {
          const p = radarPoint(i, c.viralScore, top, R - 10, candidates.length > 1 ? bottom : 0);
          // Whole pixels, so the server and the browser render identical styles.
          const size = Math.round(8 + 10 * Math.sqrt((c.metrics.views ?? 1) / maxViews));
          const isHover = hover === i;
          return (
            <motion.button
              key={c.id}
              type="button"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: isHover ? 1.35 : 1, opacity: 1 }}
              transition={{ delay: 0.2 + i * 0.08, type: "spring", stiffness: 220, damping: 16 }}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => canPick && !pending && send({ type: "pickCandidate", candidateId: c.id }, "Topic picked. The Director is briefing the Writer")}
              aria-label={`${i + 1}. ${c.title}, viral score ${c.viralScore.toFixed(2)}${canPick ? ". Pick this topic" : ""}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--bg)]"
              style={{
                left: Math.round(p.x + 10),
                top: Math.round(p.y + 10),
                width: size,
                height: size,
                background: i === 0 ? "linear-gradient(135deg,var(--brand),var(--brand-2))" : "var(--ag-scout)",
                boxShadow: i === 0 ? "0 0 16px color-mix(in oklab, var(--brand) 70%, transparent)" : isHover ? "0 0 14px color-mix(in oklab, var(--ag-scout) 70%, transparent)" : "0 0 8px color-mix(in oklab, var(--ag-scout) 45%, transparent)",
              }}
            />
          );
        })}
      </div>

      <div className="min-h-[9rem]">
        <AnimatePresence mode="wait">
          {h ? (
            <motion.div key={h.id} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }}>
              <p className="text-xs text-[var(--ink-faint)]">Rank {candidates.indexOf(h) + 1} of {candidates.length}</p>
              <h3 className="mt-1 text-lg font-semibold leading-snug">{h.title}</h3>
              {(h.matchedTopics ?? []).length > 0 && <p className="mt-1 text-xs text-brand-fg">On topic: {h.matchedTopics.join(", ")}</p>}
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                <div><dd className="font-semibold tabular-nums">{h.viralScore.toFixed(2)}</dd><dt className="text-[11px] text-[var(--ink-faint)]">Viral score</dt></div>
                <div><dd className="font-semibold tabular-nums">{compact(h.metrics.views)}</dd><dt className="text-[11px] text-[var(--ink-faint)]">Views</dt></div>
                <div><dd className="font-semibold tabular-nums">{(h.engagementRate * 100).toFixed(1)}%</dd><dt className="text-[11px] text-[var(--ink-faint)]">Engagement</dt></div>
              </dl>
              {canPick && <p className="mt-3 text-xs text-[var(--ink-soft)]">Click the dot to pick this topic. The Director briefs the Writer on it.</p>}
            </motion.div>
          ) : (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-sm text-[var(--ink-soft)]">
              <p className="font-medium text-[var(--ink)]">{candidates.length} safe topics on the radar</p>
              <p className="mt-1">Closer to the centre means a higher viral score; bigger dots have more views. The gradient dot is the Scout’s top pick. Hover a dot to inspect it.</p>
              {canPick && candidates[0] && (
                <Button className="mt-4" size="sm" variant="primary" disabled={pending} onClick={() => send({ type: "pickCandidate", candidateId: candidates[0]!.id }, "Topic picked. The Director is briefing the Writer")}>
                  Pick the top topic
                </Button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
