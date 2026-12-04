"use client";

import { motion } from "framer-motion";
import { AlertTriangle, Check, Crown } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { deriveDirector, SPOKES, type NodeState, type Spoke, type SpokeId } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { AGENT_META, GATE_LABEL } from "./meta";
import { useRunEvents } from "./run-events";

const STATE_TEXT: Record<NodeState, string> = { idle: "Idle", working: "Working", done: "Done", waiting: "Your turn", error: "Stopped" };

// Agents sit on an arc over the Director in pipeline order; you sit below it. Coordinates are % of the hub.
const CX = 50;
const CY = 47;
const RX = 40;
const RY = 37;
const ARC = [180, 144, 108, 72, 36, 0];
const POS: Record<SpokeId, { x: number; y: number }> = Object.fromEntries([
  ...SPOKES.filter((s) => s.id !== "you").map((s, i) => {
    const a = (ARC[i]! * Math.PI) / 180;
    return [s.id, { x: Math.round((CX + RX * Math.cos(a)) * 100) / 100, y: Math.round((CY - RY * Math.sin(a)) * 100) / 100 }];
  }),
  ["you", { x: CX, y: 88 }],
]) as Record<SpokeId, { x: number; y: number }>;

function SpokeLine({ id, spoke }: { id: SpokeId; spoke: Spoke }) {
  const p = POS[id];
  const color = AGENT_META[SPOKES.find((s) => s.id === id)!.agent].color;
  return (
    <line
      x1={CX}
      y1={CY}
      x2={p.x}
      y2={p.y}
      vectorEffect="non-scaling-stroke"
      data-line={spoke.line}
      className={cn(spoke.line === "out" && "vf-spoke")}
      stroke={spoke.line === "out" ? color : spoke.line === "done" ? "var(--brand)" : spoke.line === "error" ? "rgb(244 63 94)" : "var(--line)"}
      strokeOpacity={spoke.line === "done" ? 0.55 : 1}
      strokeWidth={spoke.line === "out" ? 2.5 : 1.5}
      strokeLinecap="round"
    />
  );
}

function Node({ id, spoke, runId }: { id: SpokeId; spoke: Spoke; runId: string | null }) {
  const agent = SPOKES.find((s) => s.id === id)!.agent;
  const meta = AGENT_META[agent];
  const { x, y } = POS[id];
  const size = id === "you" ? 40 : 44;
  const active = spoke.state === "working" || spoke.state === "waiting";
  const caption = id === "you" ? (spoke.gate ? GATE_LABEL[spoke.gate] : "Your approvals") : STATE_TEXT[spoke.state];
  const body = (
    <div
      className={cn("flex flex-col items-center gap-1 text-center", id === "you" ? "w-32" : "w-24")}
      data-testid={`spoke-${id}`}
      data-state={spoke.state}
      title={meta.role}
      style={{ ["--agent" as string]: meta.color } as CSSProperties}
    >
      <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
        {spoke.state === "working" && <span className="vf-spin-ring absolute inset-[-3px] rounded-full" />}
        {spoke.state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
        <span
          className={cn("grid size-full place-items-center rounded-full border transition-colors duration-500", spoke.state === "idle" ? "border-[var(--line)] bg-[var(--surface-strong)]" : "border-transparent")}
          style={
            spoke.state === "idle"
              ? undefined
              : { background: `color-mix(in oklab, ${meta.color} ${spoke.state === "done" ? 22 : 30}%, var(--surface-strong))`, boxShadow: active ? `0 0 26px -4px ${meta.color}` : undefined }
          }
        >
          <meta.Icon size={size * 0.45} style={{ color: spoke.state === "idle" ? "var(--ink-faint)" : meta.color }} />
        </span>
        {spoke.state === "done" && (
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-[var(--surface)]">
            <Check size={10} strokeWidth={3} />
          </motion.span>
        )}
        {spoke.state === "error" && (
          <span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-rose-500 text-white ring-2 ring-[var(--surface)]">
            <AlertTriangle size={9} strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="text-xs font-semibold leading-tight sm:text-sm">{meta.name}</span>
      <span className={cn("text-[10px] leading-tight sm:text-[11px]", spoke.state === "waiting" ? "font-semibold text-turn" : active ? "" : "text-[var(--ink-faint)]")} style={spoke.state === "working" ? { color: meta.color } : undefined}>
        {caption}
      </span>
    </div>
  );
  return (
    <div className="absolute" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -${size / 2}px)` }}>
      {id === "you" && spoke.state === "waiting" && runId ? (
        <Link href={`/inbox/${runId}`} aria-label={`${caption}: your turn`} className="block rounded-xl focus-visible:outline-2">
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  );
}

/**
 * Mission control as a hub: the Director in the middle, one spoke to each agent and one to you. Agents never
 * connect to each other; the only lit spoke is the exchange the Director is running right now.
 */
export function Hub({ spokes, runId }: { spokes: Record<SpokeId, Spoke>; runId: string | null }) {
  const { status, events } = useRunEvents();
  const d = deriveDirector(status, events);
  const conducting = d.state === "conducting";
  return (
    <div className="relative mx-auto mb-2 h-[340px] w-full max-w-xl sm:h-[370px]" role="img" aria-label="The Director at the centre, connected to each agent and to you" data-testid="hub">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        {SPOKES.map((s) => (
          <SpokeLine key={s.id} id={s.id} spoke={spokes[s.id]} />
        ))}
      </svg>
      {SPOKES.map((s) => (
        <Node key={s.id} id={s.id} spoke={spokes[s.id]} runId={runId} />
      ))}
      <div className="absolute flex flex-col items-center gap-1" style={{ left: `${CX}%`, top: `${CY}%`, transform: "translate(-50%, -32px)" }} data-testid="director-hub" data-state={d.state}>
        <span className="relative grid size-16 place-items-center rounded-full" style={{ ["--agent" as string]: "var(--brand)" } as CSSProperties}>
          {conducting && <span className="vf-spin-ring absolute inset-[-4px] rounded-full" />}
          {d.state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
          <span className="grid size-full place-items-center rounded-full border border-[color-mix(in_oklab,var(--brand)_55%,transparent)] bg-[color-mix(in_oklab,var(--brand)_18%,var(--surface-strong))] shadow-[0_0_40px_-10px_var(--brand)]">
            <Crown size={28} className="text-brand-fg" />
          </span>
        </span>
        <span className="rounded-full bg-[var(--surface-strong)] px-2 text-sm font-semibold">{AGENT_META.director.name}</span>
      </div>
    </div>
  );
}
