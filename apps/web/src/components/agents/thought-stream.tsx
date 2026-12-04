"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Cpu, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { groupStream, type StreamEvent, type StreamGroup } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { AGENT_META } from "./meta";
import { useRunEvents } from "./run-events";

const clock = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" }) : "";

/** Types the text out once, for lines that arrived live. */
function Typed({ text, live }: { text: string; live: boolean }) {
  const [shown, setShown] = useState(live ? 0 : text.length);
  useEffect(() => {
    if (!live) return;
    const step = Math.max(1, Math.ceil(text.length / 40));
    const id = setInterval(() => setShown((n) => (n >= text.length ? (clearInterval(id), n) : n + step)), 16);
    return () => clearInterval(id);
  }, [text, live]);
  return (
    <span className={cn(shown < text.length && "vf-caret")}>
      {text.slice(0, shown)}
    </span>
  );
}

function ToolCalls({ tools }: { tools: StreamEvent[] }) {
  const [open, setOpen] = useState(false);
  const ms = tools.reduce((a, t) => a + Number(t.latencyMs ?? 0), 0);
  const cost = tools.reduce((a, t) => a + Number(t.costUsd ?? 0), 0);
  return (
    <div className="mt-2">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 text-xs text-[var(--ink-faint)] hover:text-[var(--ink)]" aria-expanded={open}>
        <Wrench size={12} />
        {tools.length} tool call{tools.length === 1 ? "" : "s"} · {(ms / 1000).toFixed(1)} s{cost > 0 ? ` · $${cost.toFixed(4)}` : ""}
        <ChevronDown size={12} className={cn("transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mt-2 space-y-1 overflow-hidden">
            {tools.map((t, i) => {
              const d = t.detail ?? {};
              const tokens = Number(d.inputTokens ?? 0) + Number(d.outputTokens ?? 0);
              const failed = d.status === "error";
              return (
                <li key={t.id ?? i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-[var(--line)] px-2.5 py-1.5 font-mono text-[11px]">
                  <span className={cn("flex items-center gap-1", failed ? "text-rose-500" : "text-[var(--ink)]")}>
                    {String(d.tool ?? "").startsWith("PROXY") || String(d.tool ?? "").includes("_") ? <Wrench size={11} /> : <Cpu size={11} />}
                    {String(d.tool ?? t.message)}
                  </span>
                  {t.latencyMs ? <span className="text-[var(--ink-faint)]">{t.latencyMs} ms</span> : null}
                  {tokens > 0 && <span className="text-[var(--ink-faint)]">{tokens.toLocaleString("en-IN")} tok</span>}
                  {Number(t.costUsd ?? 0) > 0 && <span className="text-[var(--ink-faint)]">${Number(t.costUsd).toFixed(4)}</span>}
                  {Number(d.attempt ?? 1) > 1 && <span className="text-amber-500">attempt {String(d.attempt)}</span>}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function Group({ g, liveIds }: { g: StreamGroup; liveIds: Set<string> }) {
  const meta = AGENT_META[g.agent];
  const newest = g.items[0] ?? g.tools[0];
  return (
    <motion.li layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="relative flex gap-3 pb-5" style={{ ["--agent" as string]: meta.color } as Record<string, string>}>
      <span className="absolute bottom-0 left-[15px] top-9 w-px bg-[var(--line)]" aria-hidden />
      <span className="relative grid size-8 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${meta.color} 22%, transparent)` }}>
        <meta.Icon size={15} style={{ color: meta.color }} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold" style={{ color: meta.color }}>{meta.name}</span>
          <span className="shrink-0 font-mono text-[11px] text-[var(--ink-faint)]">{clock(newest?.createdAt)}</span>
        </div>
        <ul className="mt-1 space-y-1">
          {g.items.slice(0, 8).map((e, i) => {
            const d = e.detail ?? {};
            const pct = typeof d.progress === "number" ? d.progress : typeof d.done === "number" && typeof d.total === "number" && d.total ? d.done / d.total : null;
            return (
              <li key={e.id ?? i} className={cn("text-sm leading-snug [overflow-wrap:anywhere]", i === 0 ? "text-[var(--ink)]" : "text-[var(--ink-soft)]", e.kind === "error" && "text-rose-500", e.kind === "gate" && "font-medium text-pink-600 dark:text-pink-300")}>
                <Typed text={e.message} live={i === 0 && !!e.id && liveIds.has(e.id)} />
                {i === 0 && pct !== null && pct < 1 && (
                  <span className="mt-1 block h-1 w-40 overflow-hidden rounded-full bg-[var(--line)]">
                    <motion.span className="block h-full rounded-full" style={{ background: meta.color }} initial={false} animate={{ width: `${Math.round(pct * 100)}%` }} />
                  </span>
                )}
              </li>
            );
          })}
          {g.items.length > 8 && <li className="text-xs text-[var(--ink-faint)]">+{g.items.length - 8} earlier steps</li>}
        </ul>
        {g.tools.length > 0 && <ToolCalls tools={g.tools} />}
      </div>
    </motion.li>
  );
}

/** Each agent narrating its work, newest first, with tool calls folded underneath. */
export function ThoughtStream({ limit = 14 }: { limit?: number }) {
  const { events, liveIds, connected } = useRunEvents();
  const groups = useMemo(() => groupStream([...events].reverse()).slice(0, limit), [events, limit]);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">Thought stream</h2>
        <span className={cn("flex items-center gap-1.5 text-xs", connected ? "text-emerald-500" : "text-[var(--ink-faint)]")}>
          <span className={cn("size-1.5 rounded-full", connected ? "animate-pulse bg-emerald-500" : "bg-[var(--ink-faint)]")} />
          {connected ? "Live" : "Connecting"}
        </span>
      </div>
      {groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-[var(--ink-soft)]">The agents haven’t said anything yet. Start a run and you’ll see each one think out loud here.</p>
      ) : (
        <ul className="max-h-[560px] overflow-y-auto pr-1">
          <AnimatePresence initial={false}>
            {groups.map((g) => (
              <Group key={g.key} g={g} liveIds={liveIds} />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}
