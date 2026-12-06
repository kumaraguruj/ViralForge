"use client";

import type { ContentDraft, DraftEdits, DraftScores } from "@viralforge/core/schemas/index";
import { AlertTriangle, Check, History, Pencil, RefreshCcw, Wand2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { criticSummary } from "@/lib/ui-helpers";
import { AGENT_META } from "../agents/meta";
import { motion } from "framer-motion";
import { Badge } from "../ui/card";
import { Button } from "../ui/button";
import { DraftEditor } from "./draft-editor";
import { ConfirmDialog, TextDialog } from "./rewrite-dialog";
import { useResume } from "./use-resume";
import { useShortcuts } from "./use-shortcuts";

type Version = { version: number; reason: string; feedback: string | null; at: string };

const SCORE_LABEL: Record<keyof DraftScores, string> = { hook: "Hook", jokeDensity: "Jokes", clarity: "Clarity", originality: "Originality", policyRisk: "Policy risk" };

function Scores({ s }: { s: DraftScores }) {
  return (
    <dl className="space-y-1.5">
      {(Object.keys(SCORE_LABEL) as (keyof DraftScores)[]).map((k, i) => {
        const v = s[k];
        const good = k === "policyRisk" ? v <= 4 : v >= 6;
        const color = k === "policyRisk" ? (good ? "#34d399" : "#f43f5e") : good ? "var(--brand)" : "#f43f5e";
        return (
          <div key={k} className="grid grid-cols-[5.5rem_1fr_1.5rem] items-center gap-2 text-xs">
            <dt className="text-[var(--ink-faint)]">{SCORE_LABEL[k]}</dt>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--line)]">
              <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${v * 10}%` }} transition={{ delay: 0.15 + i * 0.07, type: "spring", stiffness: 70, damping: 16 }} />
            </div>
            <dd className={cn("text-right font-semibold tabular-nums", good ? "text-[var(--ink)]" : "text-rose-500")}>{v}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function CriticBubble({ scores, notes }: { scores: DraftScores; notes: string[] }) {
  const meta = AGENT_META.critic;
  return (
    <div className="flex gap-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${meta.color} 22%, transparent)` }}>
        <meta.Icon size={13} style={{ color: meta.color }} />
      </span>
      <div className="relative rounded-2xl rounded-tl-sm border px-3 py-2 text-xs leading-relaxed text-[var(--ink-soft)]" style={{ borderColor: "color-mix(in oklab, var(--ag-critic) 30%, transparent)", background: "color-mix(in oklab, var(--ag-critic) 7%, transparent)" }}>
        <p>{criticSummary(scores)}</p>
        {notes.map((n) => (
          <p key={n} className="mt-1 flex gap-1.5 text-amber-700 dark:text-amber-200"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{n}</p>
        ))}
      </div>
    </div>
  );
}

/** Beat timeline: one segment per beat on the Short's clock; hover or focus to light up that line. */
function BeatScrubber({ script, active, onActive }: { script: ContentDraft["script"]; active: number | null; onActive: (i: number | null) => void }) {
  const total = Math.max(1, (script.at(-1)?.t ?? 0) + 2.5);
  return (
    <div className="mt-4">
      <div className="relative flex h-6 gap-0.5" role="group" aria-label="Beat timeline" onMouseLeave={() => onActive(null)}>
        {script.map((b, i) => {
          const end = script[i + 1]?.t ?? total;
          return (
            <button
              key={i}
              type="button"
              aria-label={`Beat ${i + 1} at ${b.t.toFixed(1)} seconds`}
              onMouseEnter={() => onActive(i)}
              onFocus={() => onActive(i)}
              onClick={(e) => (e.stopPropagation(), onActive(i))}
              className={cn("relative h-full rounded transition-colors duration-150", b.punchline ? "bg-brand/45" : "bg-[var(--line)]", active === i && (b.punchline ? "bg-brand" : "bg-[var(--ink-faint)]"))}
              style={{ flexGrow: Math.max(0.4, end - b.t) }}
            >
              {b.punchline && <span className="absolute -top-1 left-1/2 -translate-x-1/2 text-[10px]">✦</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--ink-faint)]">
        <span>0 s</span>
        <span>~{Math.round(total)} s</span>
      </div>
    </div>
  );
}

export function GateA({ runId, drafts }: { runId: string; drafts: { draft: ContentDraft; versions: Version[] }[] }) {
  const [selected, setSelected] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<string, DraftEdits>>({});
  const [beat, setBeat] = useState<Record<string, number | null>>({});
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const { send, pending } = useResume(runId);
  const current = drafts[selected]?.draft;

  const approve = () => {
    if (!current) return;
    const e = edits[current.id];
    void send({ type: "approve", draftId: current.id, ...(e && Object.keys(e).length ? { edits: e } : {}) }, "Approved. Recording the voiceover and rendering now.");
  };

  const shortcuts = useMemo(
    () => ({
 "1": () => setSelected(0),
 "2": () => setSelected(1),
 "3": () => setSelected(2),
      a: approve,
      r: () => setRewriteOpen(true),
      e: () => setEditing(selected),
      Escape: () => setEditing(null),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, edits, current],
  );
  useShortcuts(shortcuts, !pending);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--ink-soft)]">
          Pick one script. Keys: <kbd className="font-mono">1</kbd> <kbd className="font-mono">2</kbd> <kbd className="font-mono">3</kbd> select, <kbd className="font-mono">E</kbd> edit, <kbd className="font-mono">R</kbd> rewrite, <kbd className="font-mono">A</kbd> approve.
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setRegenOpen(true)} disabled={pending}><RefreshCcw size={14} /> Regenerate all</Button>
          <Button size="sm" variant="danger" onClick={() => setRejectOpen(true)} disabled={pending}><X size={14} /> Reject run</Button>
        </div>
      </div>

      <div className="grid gap-4 @3xl:grid-cols-3">
        {drafts.map(({ draft: d, versions }, i) => {
          const e = edits[d.id] ?? {};
          const shown = { ...d, ...e } as ContentDraft;
          const isSel = i === selected;
          return (
            <motion.article
              key={d.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08, type: "spring", stiffness: 120, damping: 18 }}
              data-testid={`draft-${i + 1}`}
              aria-selected={isSel}
              onClick={() => setSelected(i)}
              className={cn("glass flex cursor-pointer flex-col rounded-2xl p-5", isSel ? "border-turn/70 shadow-[0_0_0_1px_rgba(245,158,11,0.35),0_20px_40px_-20px_rgba(245,158,11,0.5)]" : "hover:border-brand/40")}
            >
              <header className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs text-[var(--ink-faint)]">Draft {i + 1} · {d.tone}</span>
                  <h3 className="mt-1 font-semibold leading-snug">{shown.title}</h3>
                </div>
                {Object.keys(e).length > 0 && <Badge tone="accent"><Pencil size={11} /> Edited</Badge>}
              </header>

              {editing === i ? (
                <div className="mt-4" onClick={(ev) => ev.stopPropagation()}>
                  <DraftEditor draft={d} initial={e} onCancel={() => setEditing(null)} onSave={(next) => (setEdits((m) => ({ ...m, [d.id]: next })), setEditing(null))} />
                </div>
              ) : (
                <>
                  <p className="mt-4 text-lg font-semibold leading-snug">“{shown.hook}”</p>
                  <BeatScrubber script={shown.script} active={beat[d.id] ?? null} onActive={(j) => setBeat((m) => ({ ...m, [d.id]: j }))} />
                  <ol className="mt-3 space-y-1 text-sm">
                    {shown.script.map((b, j) => (
                      <li
                        key={j}
                        className={cn("-mx-2 flex gap-3 rounded-lg px-2 py-0.5 transition-colors", beat[d.id] === j && "bg-[var(--surface)]")}
                        onMouseEnter={() => setBeat((m) => ({ ...m, [d.id]: j }))}
                        onMouseLeave={() => setBeat((m) => ({ ...m, [d.id]: null }))}
                      >
                        <span className="w-10 shrink-0 font-mono text-xs leading-6 text-[var(--ink-faint)]">{b.t.toFixed(1)}s</span>
                        <span className={cn("leading-6", b.punchline && "text-turn")}>{b.voiceLine}</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs text-[var(--ink-soft)]">{shown.tags.join(", ")}</p>
                </>
              )}

              <div className="mt-auto space-y-4 pt-5">
                <Scores s={d.scores} />
                <CriticBubble scores={d.scores} notes={d.riskNotes} />
                {versions.length > 1 && (
                  <details className="text-xs text-[var(--ink-soft)]" onClick={(ev) => ev.stopPropagation()}>
                    <summary className="flex cursor-pointer items-center gap-1"><History size={12} /> {versions.length} versions</summary>
                    <ol className="mt-2 space-y-1 border-l border-[var(--line)] pl-3">
                      {versions.map((v) => (
                        <li key={v.version}>v{v.version} {v.reason}{v.feedback ? `: “${v.feedback}”` : ""}</li>
                      ))}
                    </ol>
                  </details>
                )}
                <div className="flex flex-wrap gap-2" onClick={(ev) => ev.stopPropagation()}>
                  <Button size="sm" variant="primary" disabled={pending} onClick={() => (setSelected(i), void send({ type: "approve", draftId: d.id, ...(Object.keys(e).length ? { edits: e } : {}) }, "Approved. Recording the voiceover and rendering now."))}>
                    <Check size={14} /> Approve
                  </Button>
                  <Button size="sm" onClick={() => (setSelected(i), setEditing(i))}><Pencil size={14} /> Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => (setSelected(i), setRewriteOpen(true))}><Wand2 size={14} /> Rewrite</Button>
                </div>
              </div>
            </motion.article>
          );
        })}
      </div>

      <TextDialog
        open={rewriteOpen}
        onOpenChange={setRewriteOpen}
        title={`Rewrite draft ${selected + 1}`}
        description="The writer redoes only this draft and keeps the old version in its history."
        placeholder="e.g. Make the ending land harder, drop the second joke"
        confirm="Rewrite draft"
        onConfirm={(feedback) => send({ type: "rewrite", draftId: current?.id, feedback }, "Rewriting that draft")}
      />
      <TextDialog
        open={regenOpen}
        onOpenChange={setRegenOpen}
        title="Regenerate all three"
        description="Three fresh drafts on the same topic. Tell the writer what to change."
        placeholder="e.g. More observational, less roast"
        confirm="Regenerate all"
        onConfirm={(feedback) => send({ type: "regenerateAll", feedback }, "Writing three new drafts")}
      />
      <ConfirmDialog open={rejectOpen} onOpenChange={setRejectOpen} title="Reject this run?" description="The topic is dropped and nothing is rendered or uploaded." confirm="Reject run" onConfirm={() => send({ type: "reject" }, "Run rejected")} />
    </div>
  );
}
