"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  getBezierPath,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  useNodesState,
} from "@xyflow/react";
import { useReducedMotion } from "framer-motion";
import { AlertTriangle, Check, Crown } from "lucide-react";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { deriveAgentStates, deriveDirector, deriveSpokes, SPOKES, type AgentState, type NodeState, type Spoke, type SpokeId, type SpokeLine } from "@/lib/agents";
import { cn } from "@/lib/cn";
import { AGENT_META, GATE_LABEL } from "./meta";
import { useRunEvents } from "./run-events";

const STATE_TEXT: Record<NodeState, string> = { idle: "Idle", working: "Working", done: "Done", waiting: "Your turn", error: "Stopped" };

type AgentData = { id: SpokeId; spoke: Spoke; detail: AgentState | null; runId: string | null; target: Position; compact: boolean };
type DirectorData = { state: ReturnType<typeof deriveDirector> };
type LinkData = { line: SpokeLine; color: string; reduce: boolean };

/**
 * Where each node sits (centres, via nodeOrigin). The crew forms an arc over the Director in pipeline order; you
 * sit below it. Each agent's handle faces the Director, so every connection runs to the hub and nowhere else.
 */
type Slot = { x: number; y: number; target: Position; source: "l" | "r" | "t" | "b" };
const ARC: Record<SpokeId, Slot> = {
  scout: { x: -440, y: 10, target: Position.Right, source: "l" },
  writer: { x: -320, y: -190, target: Position.Bottom, source: "t" },
  critic: { x: -110, y: -270, target: Position.Bottom, source: "t" },
  voice: { x: 110, y: -270, target: Position.Bottom, source: "t" },
  render: { x: 320, y: -190, target: Position.Bottom, source: "t" },
  publisher: { x: 440, y: 10, target: Position.Left, source: "r" },
  you: { x: 0, y: 210, target: Position.Top, source: "b" },
};
/** For a narrow column: the crew in two columns either side of the Director, in pipeline order, you below. */
const COLUMNS: Record<SpokeId, Slot> = {
  scout: { x: -200, y: -140, target: Position.Right, source: "l" },
  writer: { x: -200, y: 0, target: Position.Right, source: "l" },
  critic: { x: -200, y: 140, target: Position.Right, source: "l" },
  voice: { x: 200, y: -140, target: Position.Left, source: "r" },
  render: { x: 200, y: 0, target: Position.Left, source: "r" },
  publisher: { x: 200, y: 140, target: Position.Left, source: "r" },
  you: { x: 0, y: 250, target: Position.Top, source: "b" },
};
const LAYOUTS = { arc: ARC, columns: COLUMNS };

const hidden = "!size-2 !min-w-0 !border-0 !bg-transparent";

function StateIcon({ state, color, Icon }: { state: NodeState; color: string; Icon: (typeof AGENT_META)["scout"]["Icon"] }) {
  return (
    <span className="relative grid size-9 shrink-0 place-items-center" style={{ ["--agent" as string]: color } as CSSProperties}>
      {state === "working" && <span className="vf-spin-ring absolute inset-[-3px] rounded-full" />}
      {state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
      <span
        className="grid size-full place-items-center rounded-full"
        style={{ background: state === "idle" ? "var(--surface)" : `color-mix(in oklab, ${color} ${state === "done" ? 20 : 28}%, transparent)` }}
      >
        <Icon size={17} style={{ color: state === "idle" ? "var(--ink-faint)" : color }} />
      </span>
      {state === "done" && (
        <span className="absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-[var(--surface-strong)]">
          <Check size={9} strokeWidth={3} />
        </span>
      )}
      {state === "error" && (
        <span className="absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-rose-500 text-white ring-2 ring-[var(--surface-strong)]">
          <AlertTriangle size={8} strokeWidth={3} />
        </span>
      )}
    </span>
  );
}

function AgentNode({ data }: NodeProps<Node<AgentData>>) {
  const { id, spoke, detail, runId, target, compact } = data;
  const agent = SPOKES.find((s) => s.id === id)!.agent;
  const meta = AGENT_META[agent];
  const active = spoke.state === "working" || spoke.state === "waiting";
  const caption = id === "you" ? (spoke.gate ? GATE_LABEL[spoke.gate] : "Your approvals") : STATE_TEXT[spoke.state];
  const card = (
    <div
      data-testid={`spoke-${id}`}
      data-state={spoke.state}
      title={meta.role}
      className={cn(
        compact ? "w-[164px]" : "w-[184px]",
        "rounded-xl border bg-[var(--surface-strong)] p-2.5 text-left transition-[border-color,box-shadow] duration-300",
        active ? "border-transparent" : spoke.state === "error" ? "border-rose-500/50" : "border-[var(--line)]",
      )}
      style={active ? { boxShadow: `0 0 0 1px ${spoke.state === "waiting" ? "var(--turn)" : meta.color}, 0 12px 32px -14px ${spoke.state === "waiting" ? "var(--turn)" : meta.color}` } : undefined}
    >
      <div className="flex items-center gap-2.5">
        <StateIcon state={spoke.state} color={meta.color} Icon={meta.Icon} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold leading-tight">{meta.name}</div>
          <div
            className={cn("truncate text-[11px] leading-tight", spoke.state === "waiting" ? "font-semibold text-turn" : active ? "" : "text-[var(--ink-faint)]")}
            style={spoke.state === "working" ? { color: meta.color } : undefined}
          >
            {caption}
          </div>
        </div>
      </div>
      {detail?.line && spoke.state !== "idle" && <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-[var(--ink-soft)]">{detail.line}</p>}
      {spoke.state === "working" && detail?.progress !== null && detail?.progress !== undefined && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--line)]">
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round(detail.progress * 100)}%`, background: meta.color }} />
        </div>
      )}
    </div>
  );
  return (
    <>
      <Handle type="target" position={target} className={hidden} isConnectable={false} />
      {id === "you" && spoke.state === "waiting" && runId ? (
        <Link href={`/inbox/${runId}`} className="nodrag nopan block rounded-xl" aria-label={`${caption}: your turn`}>
          {card}
        </Link>
      ) : (
        card
      )}
    </>
  );
}

function DirectorNode({ data }: NodeProps<Node<DirectorData & { compact: boolean }>>) {
  const d = data.state;
  const conducting = d.state === "conducting";
  return (
    <div
      data-testid="director-hub"
      data-state={d.state}
      className={`${data.compact ? "w-[200px]" : "w-[236px]"} rounded-2xl border border-[color-mix(in_oklab,var(--brand)_45%,transparent)] bg-[color-mix(in_oklab,var(--brand)_9%,var(--surface-strong))] p-3 shadow-[0_18px_48px_-20px_var(--brand)]`}
    >
      {(["l", "r", "t", "b"] as const).map((h) => (
        <Handle key={h} id={h} type="source" position={{ l: Position.Left, r: Position.Right, t: Position.Top, b: Position.Bottom }[h]} className={hidden} isConnectable={false} />
      ))}
      <div className="flex items-center gap-2.5">
        <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--brand)_22%,transparent)]" style={{ ["--agent" as string]: "var(--brand)" } as CSSProperties}>
          {conducting && <span className="vf-spin-ring absolute inset-[-3px] rounded-full" />}
          {d.state === "waiting" && <span className="vf-pulse absolute inset-0 rounded-full" />}
          <Crown size={19} className="text-brand-fg" />
        </span>
        <div className="min-w-0">
          <div className="font-[family-name:var(--font-display)] text-base font-semibold leading-tight">Director</div>
          <div className="text-[11px] text-[var(--ink-faint)]">
            {{ idle: "Standing by", conducting: "Conducting", waiting: "Waiting for you", done: "Wrapped", error: "Stopped the run" }[d.state]}
            {d.decisions > 0 ? `, ${d.decisions} call${d.decisions === 1 ? "" : "s"}` : ""}
          </div>
        </div>
      </div>
      <p className="mt-2 line-clamp-2 text-xs leading-snug text-[var(--ink)]">{d.line ?? "Start a run and the Director briefs the Scout."}</p>
    </div>
  );
}

/** A connection between the Director and one agent. A brief travels out along it while that agent works. */
function LinkEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<Edge<LinkData>>) {
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.35 });
  const line = data?.line ?? "idle";
  const color = data?.color ?? "var(--line)";
  const stroke = line === "out" ? color : line === "done" ? "var(--brand)" : line === "error" ? "rgb(244 63 94)" : "var(--line)";
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{ stroke, strokeWidth: line === "out" ? 2.25 : 1.5, strokeOpacity: line === "done" ? 0.5 : 1, strokeDasharray: line === "idle" ? "4 5" : undefined }}
      />
      {line === "out" && !data?.reduce && (
        <>
          {/* Two packets, half a cycle apart, so a brief is always visibly on its way. */}
          {[0, 0.8].map((begin) => (
            <circle key={begin} r={3.5} fill={color} style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
              <animateMotion dur="1.6s" begin={`${begin}s`} repeatCount="indefinite" path={path} />
            </circle>
          ))}
        </>
      )}
    </>
  );
}

const nodeTypes = { agent: AgentNode, director: DirectorNode };
const edgeTypes = { link: LinkEdge };

const positionsFor = (layout: keyof typeof LAYOUTS): Node[] => [
  { id: "director", type: "director", position: { x: 0, y: 0 }, data: {} },
  ...SPOKES.map((s) => ({ id: s.id, type: "agent", position: { x: LAYOUTS[layout][s.id].x, y: LAYOUTS[layout][s.id].y }, data: {} })),
];

/**
 * The agent flow as a node canvas: the Director in the middle, a node per agent and one for you, and a
 * connection from the Director to each. Nodes can be dragged and the canvas panned; pinch or the controls zoom.
 * Scrolling the page never zooms the canvas.
 */
export function AgentFlow({ runId, height = 440, layout = "arc" }: { runId: string | null; height?: number; layout?: keyof typeof LAYOUTS }) {
  const slots = LAYOUTS[layout];
  const compact = layout === "columns";
  const { events, status } = useRunEvents();
  const reduce = useReducedMotion() ?? false;
  const states = deriveAgentStates(status, events);
  const spokes = deriveSpokes(states);
  const director = deriveDirector(status, events);
  // React Flow owns positions (so nodes can be dragged); live state is merged in on every render.
  const [positions, , onNodesChange] = useNodesState<Node>(positionsFor(layout));

  const nodes: Node[] = positions.map((n) =>
    n.id === "director"
      ? { ...n, data: { state: director, compact } }
      : {
          ...n,
          data: { id: n.id as SpokeId, spoke: spokes[n.id as SpokeId], detail: n.id === "you" ? null : states[n.id as Exclude<SpokeId, "you">], runId, target: slots[n.id as SpokeId].target, compact },
        },
  );
  const edges: Edge<LinkData>[] = useMemo(
    () =>
      SPOKES.map((s) => ({
        id: `director-${s.id}`,
        source: "director",
        sourceHandle: slots[s.id].source,
        target: s.id,
        type: "link",
        data: { line: spokes[s.id].line, color: s.id === "you" ? "var(--turn)" : AGENT_META[s.agent].color, reduce },
      })),
    [spokes, reduce, slots],
  );

  return (
    <div className="vf-flow relative w-full overflow-hidden rounded-xl" style={{ height }} role="img" aria-label="Agent flow: the Director at the centre, connected to each agent and to you" data-testid="hub">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        nodeOrigin={[0.5, 0.5]}
        fitView
        fitViewOptions={{ padding: 0.06, maxZoom: 1 }}
        minZoom={0.35}
        maxZoom={1.6}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        zoomOnDoubleClick={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="var(--line)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}
