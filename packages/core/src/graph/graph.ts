import { Command, END, START, StateGraph, isGraphInterrupt, type BaseCheckpointSaver } from "@langchain/langgraph";
import { channels, runs } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { ChannelNotConnectedError } from "../agents/publisher";
import { ChannelMismatchError } from "../composio";
import type { GateADecision, GateBDecision, PickDecision } from "../schemas";
import type { AgentId } from "./agents";
import { makeNodes, type GraphDeps } from "./nodes";
import { PipelineState, type PipelineUpdate, type PipelineValues } from "./state";

type NodeFn = (s: PipelineValues) => Promise<PipelineUpdate>;

const AGENT_OF_NODE: Record<string, AgentId> = { scout: "scout", pick: "you", creator: "writer", gateA: "you", producer: "render", gateB: "you", publisher: "publisher" };

/** Marks the run failed (and emits) on a real error; interrupts pass through untouched. */
function guarded(deps: GraphDeps, name: string, fn: NodeFn): NodeFn {
  return async (s) => {
    const started = Date.now();
    try {
      return await fn(s);
    } catch (err) {
      if (isGraphInterrupt(err)) throw err;
      const message = err instanceof Error ? err.message : String(err);
      // A wrong or missing channel account can't be fixed by retrying: block until the Channels page is fixed.
      const blocked = err instanceof ChannelMismatchError || err instanceof ChannelNotConnectedError;
      await deps.db.update(runs).set({ status: blocked ? "blocked" : "failed", error: `${name}: ${message}` }).where(eq(runs.id, s.runId));
      await deps.emit({ runId: s.runId, node: name, agent: AGENT_OF_NODE[name] ?? "writer", kind: "error", message, latencyMs: Date.now() - started });
      throw err;
    }
  };
}

export function buildGraph(deps: GraphDeps, checkpointer: BaseCheckpointSaver) {
  const n = makeNodes(deps);
  return new StateGraph(PipelineState)
    .addNode("scout", guarded(deps, "scout", n.scout))
    .addNode("pick", guarded(deps, "pick", n.pick))
    .addNode("creator", guarded(deps, "creator", n.creator))
    .addNode("gateA", guarded(deps, "gateA", n.gateA))
    .addNode("producer", guarded(deps, "producer", n.producer))
    .addNode("gateB", guarded(deps, "gateB", n.gateB))
    .addNode("publisher", guarded(deps, "publisher", n.publisher))
    .addEdge(START, "scout")
    .addEdge("scout", "pick")
    .addConditionalEdges("pick", (s) => (s.route === "pick" ? "pick" : "creator"), ["pick", "creator"])
    .addEdge("creator", "gateA")
    .addConditionalEdges("gateA", (s) => (s.route === "producer" || s.route === "creator" || s.route === "gateA" ? s.route : END), ["producer", "creator", "gateA", END])
    .addConditionalEdges("producer", (s) => (s.route === "creator" ? "creator" : "gateB"), ["creator", "gateB"])
    .addConditionalEdges("gateB", (s) => (s.route === "publisher" || s.route === "gateB" ? s.route : "creator"), ["publisher", "gateB", "creator"])
    .addEdge("publisher", END)
    .compile({ checkpointer });
}

export type PipelineGraph = ReturnType<typeof buildGraph>;
export type ResumeValue = PickDecision | GateADecision | GateBDecision;
export type Gate = "pick" | "A" | "B";

const config = (runId: string) => ({ configurable: { thread_id: runId }, recursionLimit: 100 });

export async function startRun(graph: PipelineGraph, input: { runId: string; channelId: string; selectedCandidateId?: string }, db?: GraphDeps["db"]): Promise<void> {
  let language: "ta" | "en" = "ta";
  if (db) {
    const [ch] = await db.select().from(channels).where(eq(channels.id, input.channelId));
    if (ch) language = ch.language;
  }
  await graph.invoke({ runId: input.runId, channelId: input.channelId, language, selectedCandidateId: input.selectedCandidateId ?? null }, config(input.runId));
}

export async function resumeRun(graph: PipelineGraph, runId: string, resume: ResumeValue): Promise<void> {
  await graph.invoke(new Command({ resume }), config(runId));
}

/** "Resume" button: re-runs from the last checkpoint after a failure. */
export async function retryRun(graph: PipelineGraph, runId: string): Promise<void> {
  await graph.invoke(null, config(runId));
}

export async function runSnapshot(graph: PipelineGraph, runId: string): Promise<{ values: PipelineValues; gate: Gate | null; next: string[] }> {
  const state = await graph.getState(config(runId));
  const pending = state.tasks.flatMap((t) => t.interrupts).map((i) => (i.value as { gate?: Gate } | undefined)?.gate).find(Boolean);
  return { values: state.values as PipelineValues, gate: pending ?? null, next: [...state.next] };
}
