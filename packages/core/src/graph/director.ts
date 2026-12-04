import type { ContentDraft, TrendCandidate, UploadResult } from "../schemas";
import type { PublishDecision } from "../agents/publisher";
import type { WordTiming } from "../text";

/**
 * Every step the Director can dispatch. Agents never call each other: each one runs only on a brief the
 * Director wrote and reports back to the Director, which decides who goes next. Gates are where you decide;
 * the Director opens them but never answers them.
 */
export type Agent = "scout" | "writer" | "critic" | "voice" | "render" | "publisher";
export type GateStep = "pick" | "gateA" | "gateB";
export type Step = Agent | GateStep;
export type Next = Step | "end";

export type DirectorBudget = { retries: Partial<Record<Step, number>>; rescans: number; regenerations: number; redone: string[] };
export const EMPTY_BUDGET: DirectorBudget = { retries: {}, rescans: 0, regenerations: 0, redone: [] };

export type RedoItem = { draftId: string; instruction: string; reason: "rewrite" | "regenerate"; feedback: string | null };
export type WriterBrief = { mode: "fresh"; feedback: string | null } | { mode: "redo"; items: RedoItem[] };

/** What the Director tells the agent it dispatches. The agent reads this, and only this, as its task. */
export type Brief = { to: Step; task: string; writer?: WriterBrief; draftId?: string };

export type VoiceTake = { audioPath: string; words: WordTiming[]; durationSec: number };

/** What the Director looks at: the reports agents and gates left in the run state. */
export type DirectorView = {
  candidates: TrendCandidate[];
  selectedCandidateId: string | null;
  drafts: ContentDraft[];
  /** Drafts the Writer produced that the Critic hasn't scored yet. */
  pendingWrites: number;
  /** The Critic's latest pass: which drafts missed the bar, and on what. */
  critique: { draftId: string; fails: string[] }[];
  approvedDraftId: string | null;
  /** Your gate decision to change a draft (gate A rewrite, gate B send-back). */
  rewriteTarget: string | null;
  pendingFeedback: string | null;
  voiceover: VoiceTake | null;
  voiceTooLong: { draftId: string; durationSec: number } | null;
  videoReady: boolean;
  publishDecision: PublishDecision | null;
  uploadResult: UploadResult | null;
  /** The gate's record of your decision. */
  route: string | null;
  budget: DirectorBudget;
};

export type DirectorAction = "route" | "retry" | "rescan" | "redo" | "regenerate" | "reject" | "finish" | "hold" | "fail";
export type DirectorDecision = { next: Next; action: DirectorAction; reason: string; brief: Brief | null };

const GATES: Step[] = ["pick", "gateA", "gateB"];
export const MAX_STEP_RETRIES = 1;
export const MAX_RESCANS = 1;
export const MAX_REGENERATIONS = 1;
export const TRIM_TARGET_SEC = 55;

const belowBar = (d: ContentDraft) => d.riskNotes.some((n) => n.startsWith("Below threshold"));

export const isGate = (s: Step): s is GateStep => GATES.includes(s);

/** A transient failure in a work step gets one more try; gates are never retried (they wait for you). */
export function canRetry(step: Step, budget: DirectorBudget): boolean {
  return !isGate(step) && (budget.retries[step] ?? 0) < MAX_STEP_RETRIES;
}

/** Feedback for a regeneration, written from the Critic's weakest scores. */
export function regenerationFeedback(drafts: ContentDraft[]): string {
  const weak = new Set<string>();
  for (const d of drafts) {
    for (const [k, v] of Object.entries(d.scores)) if (k === "policyRisk" ? v > 4 : v < 6) weak.add(k);
  }
  const names: Record<string, string> = { hook: "a sharper hook in the first 1.5 s", jokeDensity: "more jokes per 10 seconds", clarity: "a clearer setup", originality: "a fresher angle", policyRisk: "a safer target (punch up)" };
  const asks = [...weak].map((k) => names[k] ?? k);
  return `All three drafts missed the bar. Try again with ${asks.length ? asks.join(", ") : "stronger comedy throughout"}.`;
}

const brief = (to: Step, task: string, extra: Omit<Brief, "to" | "task"> = {}): Brief => ({ to, task, ...extra });
const fresh = (feedback: string | null, task: string) => brief("writer", task, { writer: { mode: "fresh", feedback } });
const redo = (items: RedoItem[], task: string) => brief("writer", task, { writer: { mode: "redo", items } });
const go = (next: Next, reason: string, b: Brief | null, action: DirectorAction = "route"): DirectorDecision => ({ next, action, reason, brief: b });

/** Your change request from a gate, as a brief for the Writer. */
function writerFromYou(v: DirectorView, reason: string): DirectorDecision {
  if (v.rewriteTarget) {
    return go("writer", reason, redo([{ draftId: v.rewriteTarget, instruction: `Editor feedback to apply: ${v.pendingFeedback ?? "improve it"}`, reason: "rewrite", feedback: v.pendingFeedback }], "Rewrite one draft with your feedback."));
  }
  return go("writer", reason, fresh(v.pendingFeedback, "Write three new drafts."));
}

/**
 * The Director's routing policy. Deterministic: given which step just reported (null at the start) and what
 * it produced, choose the next step, say why, and write that step's brief.
 */
export function decideNext(from: Step | null, v: DirectorView): DirectorDecision {
  switch (from) {
    case null:
      return go("scout", "Starting the run. Scout, find today's safe trending topics.", brief("scout", "Scan YouTube trending and rank safe topics."));
    case "scout":
      if (v.candidates.length === 0) {
        return v.budget.rescans < MAX_RESCANS
          ? go("scout", "No safe trending topics came back. Scout, scan again.", brief("scout", "Scan again."), "rescan")
          : go("end", "Still no safe trending topics after a second scan. Try again later.", null, "fail");
      }
      return v.selectedCandidateId
        ? go("writer", "Topic already chosen. Writer, three angles please.", fresh(null, "Write three drafts on the chosen topic."))
        : go("pick", `${v.candidates.length} safe topics found. Your pick.`, null);
    case "pick":
      return v.route === "pick"
        ? go("pick", "That pick didn't apply. Waiting for another.", null)
        : go("writer", "Topic picked. Writer, three angles please.", fresh(null, "Write three drafts on the picked topic."));
    case "writer":
      return go("critic", `${v.pendingWrites} ${v.pendingWrites === 1 ? "draft" : "drafts"} written. Critic, score ${v.pendingWrites === 1 ? "it" : "them"}.`, brief("critic", "Score the new drafts against the bar."));
    case "critic": {
      const weak = v.critique.filter((c) => c.fails.length > 0 && !v.budget.redone.includes(c.draftId));
      if (weak.length > 0) {
        const nums = weak.map((w) => v.drafts.findIndex((d) => d.id === w.draftId) + 1).filter((i) => i > 0);
        return go(
          "writer",
          `${nums.length === 1 ? `Draft ${nums[0]} is` : `Drafts ${nums.join(", ")} are`} below the bar. Writer, one more try.`,
          redo(
            weak.map((w) => ({ draftId: w.draftId, instruction: `A previous attempt scored low on: ${w.fails.join(", ")}. Write a stronger, more original version with a new angle.`, reason: "regenerate", feedback: null })),
            "Rewrite the drafts the Critic marked weak.",
          ),
          "redo",
        );
      }
      if (v.drafts.length > 0 && v.drafts.every(belowBar) && v.budget.regenerations < MAX_REGENERATIONS) {
        return go("writer", "Every draft is still below the bar. Writer, a fresh set.", fresh(regenerationFeedback(v.drafts), "Write three new drafts."), "regenerate");
      }
      return go("gateA", "Drafts are scored. Sending them to you.", null);
    }
    case "gateA":
      if (v.route === "voice") return go("voice", "Script approved. Voice, record it.", brief("voice", "Record the approved script.", v.approvedDraftId ? { draftId: v.approvedDraftId } : {}));
      if (v.route === "writer") return writerFromYou(v, "You asked for changes. Writer, over to you.");
      if (v.route === "gateA") return go("gateA", "That decision didn't apply. Waiting for another.", null);
      return go("end", "You rejected the run. Standing the crew down.", null, "reject");
    case "voice":
      if (v.voiceTooLong) {
        const feedback = `Voiceover was ${v.voiceTooLong.durationSec.toFixed(1)}s; trim to ≤ ${TRIM_TARGET_SEC} s.`;
        return go("writer", "The voiceover ran long. Writer, trim it.", redo([{ draftId: v.voiceTooLong.draftId, instruction: feedback, reason: "rewrite", feedback }], "Trim the script so the voiceover fits."));
      }
      return go("render", "Voiceover is in. Render, build the Short.", brief("render", "Render the Short and its thumbnail from the voiceover."));
    case "render":
      return go("gateB", "The Short is rendered. Over to you.", null);
    case "gateB":
      if (v.route === "publisher") return go("publisher", "Video approved. Publisher, upload it.", brief("publisher", "Upload privately, label it, then apply your decision."));
      if (v.route === "gateB") return go("gateB", "That decision didn't apply. Waiting for another.", null);
      return writerFromYou(v, "You sent it back. Writer, revise.");
    case "publisher":
      return v.uploadResult?.pendingPublic
        ? go("end", "Uploaded privately. It waits for your AI-label confirmation before going public.", null, "hold")
        : go("end", "Uploaded. Run complete.", null, "finish");
  }
}

export class GuardrailViolation extends Error {
  override readonly name = "GuardrailViolation";
}

const ALLOWED: Record<Step | "start", Next[]> = {
  start: ["scout"],
  scout: ["pick", "writer", "scout", "end"],
  pick: ["writer", "pick"],
  writer: ["critic", "writer"],
  critic: ["writer", "gateA", "critic"],
  gateA: ["voice", "writer", "gateA", "end"],
  voice: ["render", "writer", "voice"],
  render: ["gateB", "render"],
  gateB: ["publisher", "writer", "gateB"],
  publisher: ["end", "publisher"],
};

/**
 * Locked in code, whatever the Director decides: only listed moves are allowed, you only see scored drafts,
 * nothing is voiced or rendered without your gate A approval, and nothing is published without your gate B
 * decision.
 */
export function assertTransition(from: Step | null, to: Next, v: Pick<DirectorView, "approvedDraftId" | "publishDecision" | "pendingWrites">): void {
  if (!ALLOWED[from ?? "start"].includes(to)) throw new GuardrailViolation(`The Director tried to move from ${from ?? "the start"} to ${to}, which isn't allowed.`);
  if (to === "gateA" && v.pendingWrites > 0) throw new GuardrailViolation("Drafts reach you only after the Critic scores them.");
  if ((to === "voice" || to === "render") && !v.approvedDraftId) throw new GuardrailViolation("Voice and Render need your gate A approval first.");
  if (to === "publisher" && !v.publishDecision) throw new GuardrailViolation("Publishing needs your gate B decision first.");
}

/** An agent works only on a brief the Director addressed to it. */
export function assertBrief(agent: Agent, b: Brief | null): Brief {
  if (!b || b.to !== agent) throw new GuardrailViolation(`${agent} has no brief from the Director; agents only act when the Director dispatches them.`);
  return b;
}
