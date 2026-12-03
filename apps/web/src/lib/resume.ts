import { approvals, drafts, runs, trendCandidates, type Db, type RunStatus } from "@viralforge/db";
import { GateADecision, parseGateBDecision, PickDecision } from "@viralforge/core/schemas/index";
import type { GraphJob } from "@viralforge/core/queues";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

export type ResumeDeps = { db: Db; enqueue: (job: GraphJob) => Promise<string>; now: () => Date };
export type ResumeResponse = { status: 202 | 400 | 404 | 409; body: Record<string, unknown> };

const GATE: Partial<Record<RunStatus, "pick" | "A" | "B">> = { awaiting_pick: "pick", awaiting_gate_a: "A", awaiting_gate_b: "B" };

const TYPES: Record<"pick" | "A" | "B", string[]> = {
  pick: ["pickCandidate"],
  A: ["approve", "rewrite", "regenerateAll", "reject"],
  B: ["publishNow", "private", "schedule", "sendBack"],
};

const bad = (err: unknown): ResumeResponse => ({
  status: 400,
  body: { error: err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") : String(err) },
});

/**
 * Validates a gate decision against the run's current gate, then claims the gate atomically
 * (status moves on in the same UPDATE) so a double click enqueues exactly one job.
 */
export async function handleResume(deps: ResumeDeps, runId: string, body: unknown): Promise<ResumeResponse> {
  const [run] = await deps.db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return { status: 404, body: { error: "Run not found" } };
  const gate = GATE[run.status];
  if (!gate) return { status: 409, body: { error: `This run isn't waiting for you (it's ${run.status.replaceAll("_", " ")})` } };

  const type = (body as { type?: unknown } | null)?.type;
  if (typeof type === "string" && !TYPES[gate].includes(type) && Object.values(TYPES).some((t) => t.includes(type))) {
    return { status: 409, body: { error: `“${type}” belongs to a different step; this run is waiting at ${gate === "pick" ? "topic pick" : `gate ${gate}`}` } };
  }

  let resume: z.infer<typeof PickDecision> | z.infer<typeof GateADecision> | ReturnType<typeof parseGateBDecision>;
  let next: RunStatus;
  try {
    if (gate === "pick") {
      const d = PickDecision.parse(body);
      const [c] = await deps.db.select().from(trendCandidates).where(and(eq(trendCandidates.runId, runId), eq(trendCandidates.id, d.candidateId)));
      if (!c) return { status: 400, body: { error: "That topic isn't part of this run" } };
      resume = d;
      next = "drafting";
    } else if (gate === "A") {
      const d = GateADecision.parse(body);
      if (d.type === "approve" || d.type === "rewrite") {
        const [draft] = await deps.db.select({ id: drafts.id }).from(drafts).where(and(eq(drafts.runId, runId), eq(drafts.id, d.draftId)));
        if (!draft) return { status: 400, body: { error: "That draft was replaced. Reload the page to see the current drafts." } };
      }
      resume = d;
      next = d.type === "approve" ? "producing" : d.type === "reject" ? "rejected" : "drafting";
    } else {
      const d = parseGateBDecision(body, deps.now());
      resume = d;
      next = d.type === "sendBack" ? "drafting" : "publishing";
    }
  } catch (err) {
    if (err instanceof z.ZodError) return bad(err);
    throw err;
  }
  const claimed = await deps.db.update(runs).set({ status: next }).where(and(eq(runs.id, runId), eq(runs.status, run.status))).returning({ id: runs.id });
  if (claimed.length === 0) return { status: 409, body: { error: "Someone already acted on this gate" } };

  let jobId: string;
  try {
    jobId = await deps.enqueue({ kind: "resume", runId, resume });
  } catch (err) {
    // Nothing will process this decision: give the gate back so the user can try again.
    await deps.db.update(runs).set({ status: run.status }).where(eq(runs.id, runId));
    throw err;
  }
  await deps.db.insert(approvals).values({ runId, gate, decision: resume });
  return { status: 202, body: { jobId, status: next } };
}
