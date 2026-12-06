"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { deriveAgentStates, NODES, type AgentState, type NodeId, type NodeState } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { DirectorBar } from "./director-bar";
import { AgentFlow } from "./agent-flow";
import { AGENT_META, GATE_LABEL } from "./meta";
import { useRunEvents } from "./run-events";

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
        {done ? "The Director wrapped the run. The Short is on YouTube." : status === "rejected" ? "You rejected this run. Nothing was rendered or uploaded." : "All agents are idle. Start a run and the Director briefs the Scout."}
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

/** What the active agent is doing right now, large. Shown beside the canvas, or on its own on the run page. */
export function AgentSpotlight({ reviewLink = true }: { reviewLink?: boolean }) {
  const { events, status, runId } = useRunEvents();
  return <Spotlight states={deriveAgentStates(status, events)} runId={reviewLink ? runId : null} />;
}

/**
 * Mission control: the agent flow as a node canvas, the Director's calls beside it, and a spotlight on the
 * active agent. Container queries decide the layout, so it works in a narrow column and full width alike.
 */
export function AgentGraph({ spotlight = true, reviewLink = true, height = 440, layout = "arc" }: { spotlight?: boolean; reviewLink?: boolean; height?: number; layout?: "arc" | "columns" }) {
  const { runId } = useRunEvents();
  return (
    <div aria-label="Agent crew" className="@container space-y-5">
      <div className="grid items-start gap-5 @6xl:grid-cols-[minmax(0,1fr)_300px]">
        <AgentFlow runId={reviewLink ? runId : null} height={height} layout={layout} />
        <DirectorBar />
      </div>
      {spotlight && (
        <div className="border-t border-[var(--line)] pt-5">
          <AgentSpotlight reviewLink={reviewLink} />
        </div>
      )}
    </div>
  );
}
