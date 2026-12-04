import { Command, END, START, StateGraph, isGraphInterrupt, type BaseCheckpointSaver } from "@langchain/langgraph";
import { channels, runs } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { ChannelNotConnectedError, QuotaExceededError } from "../agents/publisher";
import { ChannelMismatchError } from "../composio";
import { assertTransition, canRetry, decideNext, GuardrailViolation, type DirectorBudget, type DirectorDecision, type Step } from "./director";
import type { GateADecision, GateBDecision, PickDecision } from "../schemas";
import type { AgentId } from "./agents";
import { makeNodes, openGate, setStatus, type GraphDeps } from "./nodes";
import { PipelineState, type PipelineUpdate, type PipelineValues } from "./state";

type NodeFn = (s: PipelineValues) => Promise<PipelineUpdate>;

const AGENT_OF_NODE: Record<string, AgentId> = { scout: "scout", pick: "you", creator: "writer", gateA: "you", producer: "render", gateB: "you", publisher: "publisher", director: "director" };

const NO_RETRY = (err: unknown) =>
  err instanceof ChannelMismatchError || err instanceof ChannelNotConnectedError || err instanceof QuotaExceededError || err instanceof GuardrailViolation;

/**
 * Wraps a step: on success it reports to the Director; on a one-off failure it hands the problem to the
 * Director (which retries once); otherwise it marks the run failed or blocked and stops, so Resume can pick
 * up from this step. Interrupts pass through untouched.
 */
function guarded(deps: GraphDeps, name: Step | "director", fn: NodeFn): NodeFn {
  return async (s) => {
    const started = Date.now();
    try {
      const update = await fn(s);
      return name === "director" ? update : { ...update, lastStep: name, failure: null };
    } catch (err) {
      if (isGraphInterrupt(err)) throw err;
      const message = err instanceof Error ? err.message : String(err);
      if (name !== "director" && !NO_RETRY(err) && canRetry(name, s.directorBudget)) {
        return { lastStep: name, failure: { step: name, message } };
      }
      const blocked = err instanceof ChannelMismatchError || err instanceof ChannelNotConnectedError;
      await deps.db.update(runs).set({ status: blocked ? "blocked" : "failed", error: `${name}: ${message}` }).where(eq(runs.id, s.runId));
      await deps.emit({ runId: s.runId, node: name, agent: AGENT_OF_NODE[name] ?? "director", kind: "error", message, latencyMs: Date.now() - started });
      throw err;
    }
  };
}

const GATE_STATUS = { pick: "awaiting_pick", gateA: "awaiting_gate_a", gateB: "awaiting_gate_b" } as const;
const GATE_MESSAGE = { pick: "Waiting for a topic pick", gateA: "Scripts waiting for approval", gateB: "Video waiting for final approval" } as const;

/** The Director: every step reports here; it decides the next one, inside locked guardrails. */
function makeDirector(deps: GraphDeps): NodeFn {
  return async (s) => {
    const from = s.lastStep;
    if (!from) throw new GuardrailViolation("The Director was reached without a reporting step.");
    const decision: DirectorDecision = s.failure
      ? { next: s.failure.step, action: "retry", reason: `${STEP_LABEL[s.failure.step]} hit a snag (${s.failure.message}). Trying once more.` }
      : decideNext(from, {
          candidates: s.candidates,
          selectedCandidateId: s.selectedCandidateId,
          drafts: s.drafts,
          approvedDraftId: s.approvedDraftId,
          publishDecision: s.publishDecision,
          uploadResult: s.uploadResult,
          route: s.route,
          budget: s.directorBudget,
        });
    assertTransition(from, decision.next, s);

    const b = s.directorBudget;
    const budget: DirectorBudget =
      decision.action === "retry"
        ? { ...b, retries: { ...b.retries, [decision.next]: (b.retries[decision.next as Step] ?? 0) + 1 } }
        : decision.action === "rescan"
          ? { ...b, rescans: b.rescans + 1 }
          : decision.action === "regenerate"
            ? { ...b, regenerations: b.regenerations + 1 }
            : b;

    await deps.emit({
      runId: s.runId,
      node: "director",
      agent: "director",
      kind: decision.action === "fail" ? "error" : "end",
      message: decision.reason,
      detail: { from, next: decision.next, action: decision.action },
    });

    if (decision.action === "fail") await setStatus(deps, s.runId, "failed", { error: `director: ${decision.reason}` });
    const next = decision.next;
    if ((next === "pick" || next === "gateA" || next === "gateB") && from !== next) {
      await openGate(deps, s.runId, GATE_STATUS[next], next, GATE_MESSAGE[next]);
    }

    return {
      directorNext: next,
      directorBudget: budget,
      failure: null,
      route: null,
      ...(decision.action === "rescan" ? { candidates: [] } : {}),
      ...(decision.action === "regenerate" ? { pendingFeedback: decision.feedback ?? null, rewriteTarget: null } : {}),
    };
  };
}

const STEP_LABEL: Record<Step, string> = { scout: "Scout", pick: "Your pick", creator: "Writer", gateA: "Gate A", producer: "Voice and Render", gateB: "Gate B", publisher: "Publisher" };

export function buildGraph(deps: GraphDeps, checkpointer: BaseCheckpointSaver) {
  const n = makeNodes(deps);
  const steps: Step[] = ["scout", "pick", "creator", "gateA", "producer", "gateB", "publisher"];
  const g = new StateGraph(PipelineState)
    .addNode("director", guarded(deps, "director", makeDirector(deps)))
    .addNode("scout", guarded(deps, "scout", n.scout))
    .addNode("pick", guarded(deps, "pick", n.pick))
    .addNode("creator", guarded(deps, "creator", n.creator))
    .addNode("gateA", guarded(deps, "gateA", n.gateA))
    .addNode("producer", guarded(deps, "producer", n.producer))
    .addNode("gateB", guarded(deps, "gateB", n.gateB))
    .addNode("publisher", guarded(deps, "publisher", n.publisher))
    .addEdge(START, "scout")
    // Hub and spoke: every step reports to the Director, and only the Director decides what runs next.
    .addEdge("scout", "director")
    .addEdge("pick", "director")
    .addEdge("creator", "director")
    .addEdge("gateA", "director")
    .addEdge("producer", "director")
    .addEdge("gateB", "director")
    .addEdge("publisher", "director")
    .addConditionalEdges("director", (s) => (s.directorNext && s.directorNext !== "end" ? s.directorNext : END), [...steps, END]);
  return g.compile({ checkpointer });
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
