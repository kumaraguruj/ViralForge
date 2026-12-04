import type { RunStatus } from "@viralforge/db";

export type AgentId = "director" | "scout" | "writer" | "critic" | "voice" | "render" | "publisher" | "you";
export type NodeId = "scout" | "pick" | "writer" | "critic" | "gateA" | "voice" | "render" | "gateB" | "publisher";
export type NodeState = "idle" | "working" | "done" | "waiting" | "error";

export type StreamEvent = {
  id?: string;
  runId: string | null;
  node: string;
  agent?: AgentId | null;
  kind: "start" | "progress" | "end" | "tool" | "error" | "gate";
  message: string;
  latencyMs?: number | null;
  costUsd?: number | string | null;
  detail?: Record<string, unknown> | null;
  createdAt?: string | Date | null;
};

/** Pipeline order as drawn on the mission-control graph. */
export const NODES: { id: NodeId; agent: AgentId; gate?: "pick" | "A" | "B" }[] = [
  { id: "scout", agent: "scout" },
  { id: "pick", agent: "you", gate: "pick" },
  { id: "writer", agent: "writer" },
  { id: "critic", agent: "critic" },
  { id: "gateA", agent: "you", gate: "A" },
  { id: "voice", agent: "voice" },
  { id: "render", agent: "render" },
  { id: "gateB", agent: "you", gate: "B" },
  { id: "publisher", agent: "publisher" },
];

const index = (id: NodeId) => NODES.findIndex((n) => n.id === id);

export type AgentState = { state: NodeState; line: string | null; progress: number | null };

const time = (e: StreamEvent) => (e.createdAt ? new Date(e.createdAt).getTime() : 0);

function lastBy(events: StreamEvent[], agents: AgentId[]): StreamEvent | undefined {
  return [...events].filter((e) => e.agent && agents.includes(e.agent) && e.kind !== "tool").sort((a, b) => time(a) - time(b)).at(-1);
}

function progressOf(e: StreamEvent | undefined): number | null {
  const d = e?.detail;
  if (!d) return null;
  if (typeof d.progress === "number") return Math.max(0, Math.min(1, d.progress));
  if (typeof d.done === "number" && typeof d.total === "number" && d.total > 0) return d.done / d.total;
  return null;
}

/** Which node the run is on right now (by status and, inside a two-agent phase, by who spoke last). */
function currentIndex(status: RunStatus | null, events: StreamEvent[]): number {
  switch (status) {
    case "scouting":
      return index("scout");
    case "awaiting_pick":
      return index("pick");
    case "drafting":
      return lastBy(events, ["writer", "critic"])?.agent === "critic" ? index("critic") : index("writer");
    case "awaiting_gate_a":
      return index("gateA");
    case "producing":
      return lastBy(events, ["voice", "render"])?.agent === "render" ? index("render") : index("voice");
    case "awaiting_gate_b":
      return index("gateB");
    case "publishing":
    case "blocked":
      return index("publisher");
    case "done":
      return NODES.length;
    default:
      return -1;
  }
}

/** Live state of every node on the graph: done / working / waiting / error / idle, with its latest line. */
export function deriveAgentStates(status: RunStatus | null, events: StreamEvent[]): Record<NodeId, AgentState> {
  let cur = currentIndex(status, events);
  let errorAt = -1;
  if (status === "failed") {
    const err = [...events].filter((e) => e.kind === "error" && e.agent && e.agent !== "you").sort((a, b) => time(a) - time(b)).at(-1);
    errorAt = err ? NODES.findIndex((n) => n.agent === err.agent) : -1;
    cur = errorAt;
  }
  if (status === "rejected") cur = index("gateA") + 1;

  const out = {} as Record<NodeId, AgentState>;
  NODES.forEach((n, i) => {
    const last = n.agent === "you" ? undefined : lastBy(events, [n.agent]);
    const line = last?.message ?? null;
    let state: NodeState = "idle";
    if (i < cur) state = "done";
    else if (i === errorAt) state = "error";
    else if (i === cur) state = n.agent === "you" || status === "blocked" ? "waiting" : "working";
    out[n.id] = { state, line, progress: state === "working" ? progressOf(last) : state === "done" ? 1 : null };
  });
  return out;
}

export type StreamGroup = { key: string; agent: AgentId; items: StreamEvent[]; tools: StreamEvent[] };

/** Consecutive events by the same agent become one group; tool calls are nested under it. Input newest first. */
export function groupStream(eventsNewestFirst: StreamEvent[]): StreamGroup[] {
  const groups: StreamGroup[] = [];
  for (const e of eventsNewestFirst) {
    const agent = (e.agent ?? "writer") as AgentId;
    let g = groups.at(-1);
    if (!g || g.agent !== agent) {
      g = { key: `${agent}-${e.id ?? groups.length}`, agent, items: [], tools: [] };
      groups.push(g);
    }
    (e.kind === "tool" ? g.tools : g.items).push(e);
  }
  return groups;
}

export type TimelineSegment = { agent: AgentId; startMs: number; endMs: number; durationMs: number; costUsd: number; tokens: number; toolCalls: number };

/** One segment per agent (first to last event), with Claude cost and tokens summed. Input oldest first. */
export function buildTimeline(eventsOldestFirst: StreamEvent[]): { segments: TimelineSegment[]; totalMs: number; totalCostUsd: number; totalTokens: number } {
  const map = new Map<AgentId, TimelineSegment>();
  const evs = eventsOldestFirst.filter((e) => e.agent && e.agent !== "you" && e.agent !== "director");
  for (const e of evs) {
    const t = time(e);
    const agent = e.agent as AgentId;
    const seg = map.get(agent) ?? { agent, startMs: t, endMs: t, durationMs: 0, costUsd: 0, tokens: 0, toolCalls: 0 };
    seg.endMs = Math.max(seg.endMs, t);
    seg.startMs = Math.min(seg.startMs, t);
    seg.durationMs = seg.endMs - seg.startMs;
    if (e.kind === "tool") {
      seg.toolCalls += 1;
      seg.costUsd += Number(e.costUsd ?? 0);
      const d = e.detail ?? {};
      seg.tokens += Number(d.inputTokens ?? 0) + Number(d.outputTokens ?? 0);
    }
    map.set(agent, seg);
  }
  const segments = [...map.values()].sort((a, b) => a.startMs - b.startMs);
  const first = segments[0]?.startMs ?? 0;
  const last = Math.max(0, ...segments.map((s) => s.endMs));
  return {
    segments,
    totalMs: segments.length ? last - first : 0,
    totalCostUsd: segments.reduce((a, s) => a + s.costUsd, 0),
    totalTokens: segments.reduce((a, s) => a + s.tokens, 0),
  };
}

export type DirectorState = { state: "idle" | "conducting" | "waiting" | "done" | "error"; line: string | null; next: string | null; action: string | null; decisions: number };

/** The conductor's view: its latest call, where it sent the run, and how many decisions it has made. */
export function deriveDirector(status: RunStatus | null, events: StreamEvent[]): DirectorState {
  const mine = events.filter((e) => e.agent === "director").sort((a, b) => time(a) - time(b));
  const last = mine.at(-1);
  const state: DirectorState["state"] =
    status === null ? "idle" : status === "done" || status === "rejected" ? "done" : status === "failed" || status === "blocked" ? "error" : status.startsWith("awaiting") ? "waiting" : "conducting";
  return {
    state,
    line: last?.message ?? null,
    next: typeof last?.detail?.next === "string" ? last.detail.next : null,
    action: typeof last?.detail?.action === "string" ? last.detail.action : null,
    decisions: mine.length,
  };
}
