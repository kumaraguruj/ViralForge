"use client";

import type { ContentDraft, DraftEdits, DraftScores } from "@viralforge/core/schemas/index";
import { AlertTriangle, Check, History, Pencil, RefreshCcw, Wand2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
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
    <dl className="grid grid-cols-5 gap-2 text-center">
      {(Object.keys(SCORE_LABEL) as (keyof DraftScores)[]).map((k) => {
        const v = s[k];
        const good = k === "policyRisk" ? v <= 4 : v >= 6;
        return (
          <div key={k}>
            <dd className={cn("text-lg font-semibold tabular-nums", good ? "text-[var(--ink)]" : "text-rose-500")}>{v}</dd>
            <dt className="text-[11px] text-[var(--ink-faint)]">{SCORE_LABEL[k]}</dt>
          </div>
        );
      })}
    </dl>
  );
}

export function GateA({ runId, drafts }: { runId: string; drafts: { draft: ContentDraft; versions: Version[] }[] }) {
  const [selected, setSelected] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<string, DraftEdits>>({});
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

      <div className="grid gap-4 lg:grid-cols-3">
        {drafts.map(({ draft: d, versions }, i) => {
          const e = edits[d.id] ?? {};
          const shown = { ...d, ...e } as ContentDraft;
          const isSel = i === selected;
          return (
            <article
              key={d.id}
              data-testid={`draft-${i + 1}`}
              aria-selected={isSel}
              onClick={() => setSelected(i)}
              className={cn("glass flex cursor-pointer flex-col rounded-2xl p-5 transition", isSel ? "border-pink-400/70 shadow-[0_0_0_1px_rgba(236,72,153,0.35),0_20px_40px_-20px_rgba(139,92,246,0.5)]" : "hover:border-violet-400/40")}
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
                  <ol className="mt-3 space-y-2 text-sm">
                    {shown.script.map((b, j) => (
                      <li key={j} className="flex gap-3">
                        <span className="w-10 shrink-0 font-mono text-xs leading-6 text-[var(--ink-faint)]">{b.t.toFixed(1)}s</span>
                        <span className={cn("leading-6", b.punchline && "text-pink-600 dark:text-pink-300")}>{b.voiceLine}</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-3 text-xs text-[var(--ink-soft)]">{shown.tags.join(", ")}</p>
                </>
              )}

              <div className="mt-auto space-y-4 pt-5">
                <Scores s={d.scores} />
                {d.riskNotes.length > 0 && (
                  <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                    {d.riskNotes.map((n) => (
                      <li key={n} className="flex gap-2"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{n}</li>
                    ))}
                  </ul>
                )}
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
            </article>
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
