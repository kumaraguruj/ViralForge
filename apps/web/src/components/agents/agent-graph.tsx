"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { deriveAgentStates, NODES, type AgentState, type NodeId, type NodeState } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { DirectorBar } from "./director-bar";
import { AGENT_META, GATE_LABEL } from "./meta";
import { useRunEvents } from "./run-events";

const STATE_TEXT: Record<NodeState, string> = { idle: "Idle", working: "Working", done: "Done", waiting: "Your turn", error: "Stopped" };

function Avatar({ agentId, state, size = 44 }: { agentId: keyof typeof AGENT_META; state: NodeState; size?: number }) {
  const { Icon, color } = AGENT_META[agentId];
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size, ["--agent" as string]: color } as CSSProperties}>
      {state === "working" && <span className="vf-spin-ring absolute inset-[-3px] rounded-full" />}
      {state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
      <span
        className={cn("grid size-full place-items-center rounded-full border transition-colors duration-500", state === "idle" ? "border-[var(--line)] bg-[var(--surface)]" : "border-transparent")}
        style={state === "idle" ? undefined : { background: `color-mix(in oklab, ${color} ${state === "done" ? 22 : 30}%, transparent)`, boxShadow: state === "working" ? `0 0 24px -4px ${color}` : undefined }}
      >
        <Icon size={size * 0.45} style={{ color: state === "idle" ? "var(--ink-faint)" : color }} />
      </span>
      {state === "done" && (
        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-[var(--bg)]">
          <Check size={10} strokeWidth={3} />
        </motion.span>
      )}
      {state === "error" && (
        <span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-rose-500 text-white ring-2 ring-[var(--bg)]">
          <AlertTriangle size={9} strokeWidth={3} />
        </span>
      )}
    </span>
  );
}

function AgentCard({ id, s }: { id: NodeId; s: AgentState }) {
  const node = NODES.find((n) => n.id === id)!;
  const meta = AGENT_META[node.agent];
  const live = s.state === "working";
  return (
    <motion.div
      layout
      data-testid={`agent-${id}`}
      data-state={s.state}
      title={meta.role}
      className={cn(
 "glass relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-3 transition-[border-color,box-shadow] duration-500 lg:flex-col lg:items-start lg:gap-2.5",
        live && "shadow-[0_18px_40px_-22px_var(--agent)]",
        s.state === "error" && "border-rose-500/50",
      )}
      style={{ ["--agent" as string]: meta.color, ...(live ? { borderColor: `color-mix(in oklab, ${meta.color} 55%, transparent)` } : {}) } as Record<string, string>}
    >
      <Avatar agentId={node.agent} state={s.state} size={40} />
      <div className="min-w-0 flex-1 lg:w-full">
        <div className="truncate text-sm font-semibold leading-tight">{meta.name}</div>
        <div className={cn("truncate text-xs", live ? "" : "text-[var(--ink-faint)]")} style={live ? { color: meta.color } : undefined}>
          {STATE_TEXT[s.state]}
          {live && s.progress !== null ? ` · ${Math.round(s.progress * 100)}%` : ""}
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--line)]">
          {s.progress !== null && (
            <motion.div className="h-full rounded-full" style={{ background: meta.color }} initial={false} animate={{ width: `${Math.round(s.progress * 100)}%` }} transition={{ type: "spring", stiffness: 70, damping: 18 }} />
          )}
          {live && s.progress === null && <div className="vf-flow-x h-full w-full opacity-70" style={{ ["--from" as string]: meta.color } as CSSProperties} />}
        </div>
      </div>
    </motion.div>
  );
}

function GateNode({ id, s, runId }: { id: NodeId; s: AgentState; runId: string | null }) {
  const node = NODES.find((n) => n.id === id)!;
  const waiting = s.state === "waiting";
  const body = (
    <div data-testid={`agent-${id}`} data-state={s.state} className="flex flex-col items-center justify-center gap-1.5 px-0.5 py-1 text-center lg:w-16">
      <Avatar agentId="you" state={s.state === "working" ? "waiting" : s.state} size={36} />
      <span className={cn("max-w-[6.5rem] text-[11px] leading-tight", waiting ? "font-semibold text-turn" : "text-[var(--ink-faint)]")}>
        {waiting ? "Your turn" : GATE_LABEL[node.gate!]}
      </span>
    </div>
  );
  return waiting && runId ? (
    <Link href={`/inbox/${runId}`} className="rounded-xl focus-visible:outline-2" aria-label={`${GATE_LABEL[node.gate!]}: your turn`}>
      {body}
    </Link>
  ) : (
    body
  );
}

/** Wire between nodes: packets flow toward a working/waiting node, solid once both ends are done. */
function Wire({ from, to }: { from: AgentState; to: AgentState }) {
  const vertical = false;
  const flowing = from.state === "done" && (to.state === "working" || to.state === "waiting");
  const done = from.state === "done" && to.state === "done";
  return (
    <div className={cn("flex items-center justify-center", vertical ? "h-6 w-full" : "mt-4 w-3 shrink-0 self-start lg:mt-0 lg:w-7 lg:self-center")} aria-hidden>
      <div
        className={cn(vertical ? "h-full w-0.5" : "h-0.5 w-full", "rounded-full", flowing ? (vertical ? "vf-flow-y" : "vf-flow-x") : done ? "accent-gradient" : "bg-[var(--line)]")}
        style={{ ["--from" as string]: "var(--brand)" } as CSSProperties}
      />
    </div>
  );
}

/** The one agent that matters right now, large: what it is doing, its progress and its last few steps. */
function Spotlight({ states, runId }: { states: Record<NodeId, AgentState>; runId: string | null }) {
  const { events, status, liveIds } = useRunEvents();
  const focus =
    NODES.find((n) => states[n.id].state === "working") ??
    NODES.find((n) => states[n.id].state === "waiting") ??
    NODES.find((n) => states[n.id].state === "error") ??
    null;

  if (!focus) {
    const done = status === "done";
    return (
      <div className="flex items-center gap-3 text-sm text-[var(--ink-soft)]">
        <span className={cn("size-2 rounded-full", done ? "bg-emerald-500" : "bg-[var(--ink-faint)]")} />
        {done ? "All six agents finished. The Short is on YouTube." : status === "rejected" ? "You rejected this run. Nothing was rendered or uploaded." : "All agents are idle. Start a run to wake the Scout."}
      </div>
    );
  }

  const meta = AGENT_META[focus.agent];
  const s = states[focus.id];
  const mine = events.filter((e) => e.agent === focus.agent && e.kind !== "tool");
  const lastTool = [...events].reverse().find((e) => e.agent === focus.agent && e.kind === "tool");
  const latest = mine.at(-1);
  const recent = mine.slice(-4, -1).reverse();

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start" style={{ ["--agent" as string]: meta.color } as CSSProperties} data-testid="spotlight">
      <Avatar agentId={focus.agent} state={s.state} size={56} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-lg font-semibold" style={{ color: meta.color }}>
            {focus.gate ? GATE_LABEL[focus.gate] : meta.name}
          </span>
          <span className="text-sm text-[var(--ink-soft)]">{focus.gate ? "The agents are waiting for you" : s.state === "error" ? "stopped" : meta.role.toLowerCase()}</span>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={latest?.id ?? latest?.message ?? focus.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={cn("mt-1 text-base text-[var(--ink)] [overflow-wrap:anywhere]", s.state === "working" && "vf-caret", s.state === "error" && "text-rose-500")}
          >
            {focus.gate ? (status === "awaiting_pick" ? "The Scout ranked today's safe topics. Pick the one to write about." : status === "awaiting_gate_a" ? "Three drafts are scored and ready. Approve one, edit it, or ask for a rewrite." : "The Short is rendered. Watch it, then publish, schedule or send it back.") : (latest?.message ?? meta.role)}
          </motion.p>
        </AnimatePresence>
        {s.progress !== null && s.state === "working" && (
          <div className="mt-3 flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
              <motion.div className="h-full rounded-full" style={{ background: meta.color }} initial={false} animate={{ width: `${Math.round(s.progress * 100)}%` }} />
            </div>
            <span className="font-mono text-xs tabular-nums text-[var(--ink-soft)]">{Math.round(s.progress * 100)}%</span>
          </div>
        )}
        {!focus.gate && recent.length > 0 && (
          <ul className="mt-3 space-y-0.5 text-sm text-[var(--ink-faint)]">
            {recent.map((e, i) => (
              <li key={e.id ?? i} className="truncate">{e.message}</li>
            ))}
          </ul>
        )}
        {!focus.gate && lastTool && (
          <p className="mt-3 inline-flex flex-wrap items-center gap-x-2 rounded-lg border border-[var(--line)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-soft)]">
            <span>{String(lastTool.detail?.tool ?? lastTool.message)}</span>
            {lastTool.latencyMs ? <span className="text-[var(--ink-faint)]">{lastTool.latencyMs} ms</span> : null}
            {Number(lastTool.costUsd ?? 0) > 0 && <span className="text-[var(--ink-faint)]">${Number(lastTool.costUsd).toFixed(4)}</span>}
            {lastTool.id && liveIds.has(lastTool.id) && <span className="text-emerald-500">live</span>}
          </p>
        )}
        {focus.gate && runId && (
          <Link href={`/inbox/${runId}`} className="accent-gradient mt-3 inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium text-brand-ink">
            Review now
          </Link>
        )}
      </div>
    </div>
  );
}

/** Mission control: every agent as a live node, the human gates between them, and a spotlight on the active one. */
export function AgentGraph({ spotlight = true, reviewLink = true }: { spotlight?: boolean; reviewLink?: boolean }) {
  const { events, status, runId } = useRunEvents();
  const states = deriveAgentStates(status, events);

  const row = () =>
    NODES.map((n, i) => (
      <div key={n.id} className="contents">
        {i > 0 && <Wire from={states[NODES[i - 1]!.id]} to={states[n.id]} />}
        {n.gate ? <GateNode id={n.id} s={states[n.id]} runId={runId} /> : <AgentCard id={n.id} s={states[n.id]} />}
      </div>
    ));

  // Phones: a compact strip of avatars (scrolls sideways) so the gate below stays in view.
  const strip = () =>
    NODES.map((n, i) => {
      const st = states[n.id];
      const meta = AGENT_META[n.agent];
      return (
        <div key={n.id} className="contents">
          {i > 0 && <Wire from={states[NODES[i - 1]!.id]} to={st} />}
          <div className="flex w-14 shrink-0 flex-col items-center gap-1 text-center" data-state={st.state}>
            <Avatar agentId={n.agent} state={n.gate && st.state === "working" ? "waiting" : st.state} size={n.gate ? 30 : 36} />
            <span className={cn("text-[10px] leading-tight", st.state === "working" || st.state === "waiting" ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-faint)]")}>
              {n.gate ? (st.state === "waiting" ? "You" : n.gate === "pick" ? "Pick" : `Gate ${n.gate}`) : meta.name}
            </span>
          </div>
        </div>
      );
    });

  return (
    <div aria-label="Agent pipeline" className="space-y-5">
      <DirectorBar />
      <div className="relative hidden items-stretch lg:flex">{row()}</div>
      <div className="-mx-2 flex items-start overflow-x-auto px-2 pb-1 lg:hidden">{strip()}</div>
      {spotlight && (
        <div className="border-t border-[var(--line)] pt-5">
          <Spotlight states={states} runId={reviewLink ? runId : null} />
        </div>
      )}
    </div>
  );
}
