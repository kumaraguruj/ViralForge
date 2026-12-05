"use client";

import type { TrendCandidate } from "@viralforge/core/schemas/index";
import { BadgeCheck, CircleHelp, SquarePlay } from "lucide-react";
import { Badge } from "../ui/card";
import { Button } from "../ui/button";
import { useResume } from "./use-resume";

const ago = (iso: string) => {
  const h = Math.max(0, (Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? `${Math.round(h * 60)} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} d ago`;
};
const compact = (n?: number) => (n === undefined ? "—" : new Intl.NumberFormat("en-IN", { notation: "compact" }).format(n));

export function CandidateList({ runId, candidates, canPick }: { runId: string; candidates: TrendCandidate[]; canPick: boolean }) {
  const { send, pending } = useResume(runId);
  const top = Math.max(...candidates.map((c) => c.viralScore), 1);
  if (candidates.length === 0) return <p className="py-8 text-center text-sm text-[var(--ink-soft)]">No safe trending topics found in this scan. Start another run in a few hours.</p>;
  return (
    <ol className="divide-y divide-[var(--line)]">
      {candidates.map((c, i) => {
        const verified = c.factCheck.status === "verified";
        return (
          <li key={c.id} className="grid gap-3 py-4 sm:grid-cols-[2rem_1fr_auto] sm:items-center">
            <span className="hidden text-sm tabular-nums text-[var(--ink-faint)] sm:block">{i + 1}</span>
            <div className={verified ? "" : "opacity-90"}>
              <div className="flex flex-wrap items-center gap-2">
                <SquarePlay size={16} className="text-rose-500" aria-label="YouTube" />
                <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">{c.title}</a>
                {verified ? (
                  <Badge tone="good"><BadgeCheck size={12} /> Verified</Badge>
                ) : (
                  <Badge tone="neutral" title="Not yet corroborated by a second source"><CircleHelp size={12} /> Unverified</Badge>
                )}
                {(c.matchedTopics ?? []).map((t) => (
                  <Badge key={t} tone="accent" title="One of the channel's topics">
                    {t}
                  </Badge>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-soft)]">
                <span className="flex items-center gap-2">
                  <span className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--line)]">
                    <span className="accent-gradient block h-full rounded-full" style={{ width: `${(c.viralScore / top) * 100}%` }} />
                  </span>
                  <span className="tabular-nums">{c.viralScore.toFixed(2)}</span>
                </span>
                <span>{compact(c.metrics.views)} views</span>
                <span>{compact(c.metrics.likes)} likes</span>
                <span>{ago(c.publishedAt)}</span>
              </div>
            </div>
            {canPick && (
              <Button size="sm" variant={i === 0 ? "primary" : "outline"} disabled={pending} onClick={() => send({ type: "pickCandidate", candidateId: c.id }, "Topic picked. The Director is briefing the Writer")}>
                Pick this topic
              </Button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
