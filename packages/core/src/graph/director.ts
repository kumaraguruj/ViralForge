import type { ContentDraft, TrendCandidate, UploadResult } from "../schemas";
import type { PublishDecision } from "../agents/publisher";

/** Every step the Director can route to. Gates are where you decide; the Director only routes into them. */
export type Step = "scout" | "pick" | "creator" | "gateA" | "producer" | "gateB" | "publisher";
export type Next = Step | "end";

export type DirectorBudget = { retries: Partial<Record<Step, number>>; rescans: number; regenerations: number };
export const EMPTY_BUDGET: DirectorBudget = { retries: {}, rescans: 0, regenerations: 0 };

/** What the Director looks at. */
export type DirectorView = {
  candidates: TrendCandidate[];
  selectedCandidateId: string | null;
  drafts: ContentDraft[];
  approvedDraftId: string | null;
  publishDecision: PublishDecision | null;
  uploadResult: UploadResult | null;
  /** The step's own intent (gates record your decision here). */
  route: string | null;
  budget: DirectorBudget;
};

export type DirectorAction = "route" | "retry" | "rescan" | "regenerate" | "reject" | "finish" | "fail";
export type DirectorDecision = { next: Next; action: DirectorAction; reason: string; feedback?: string };

const GATES: Step[] = ["pick", "gateA", "gateB"];
export const MAX_STEP_RETRIES = 1;
export const MAX_RESCANS = 1;
export const MAX_REGENERATIONS = 1;

const belowBar = (d: ContentDraft) => d.riskNotes.some((n) => n.startsWith("Below threshold"));

/** A transient failure in a work step gets one more try; gates are never retried (they wait for you). */
export function canRetry(step: Step, budget: DirectorBudget): boolean {
  return !GATES.includes(step) && (budget.retries[step] ?? 0) < MAX_STEP_RETRIES;
}

/** Feedback for a regeneration, written from the Critic's weakest scores. */
export function regenerationFeedback(drafts: ContentDraft[]): string {
  const weak = new Map<string, number>();
  for (const d of drafts) {
    for (const [k, v] of Object.entries(d.scores)) {
      if (k === "policyRisk" ? v > 4 : v < 6) weak.set(k, Math.max(weak.get(k) ?? 0, 1) + 1);
    }
  }
  const names: Record<string, string> = { hook: "a sharper hook in the first 1.5 s", jokeDensity: "more jokes per 10 seconds", clarity: "a clearer setup", originality: "a fresher angle", policyRisk: "a safer target (punch up)" };
  const asks = [...weak.keys()].map((k) => names[k] ?? k);
  return `All three drafts missed the bar. Try again with ${asks.length ? asks.join(", ") : "stronger comedy throughout"}.`;
}

/**
 * The Director's routing policy. Deterministic: given where the run came from and what it produced, choose
 * the next step and say why. It routes into gates but never answers them.
 */
export function decideNext(from: Step, v: DirectorView): DirectorDecision {
  switch (from) {
    case "scout":
      if (v.candidates.length === 0) {
        return v.budget.rescans < MAX_RESCANS
          ? { next: "scout", action: "rescan", reason: "No safe trending topics came back. Scanning again." }
          : { next: "end", action: "fail", reason: "Still no safe trending topics after a second scan. Try again later." };
      }
      return v.selectedCandidateId
        ? { next: "creator", action: "route", reason: "Topic already chosen. Handing it to the Writer." }
        : { next: "pick", action: "route", reason: `${v.candidates.length} safe topics found. Your pick.` };
    case "pick":
      return v.route === "pick"
        ? { next: "pick", action: "route", reason: "That pick didn't apply. Waiting for another." }
        : { next: "creator", action: "route", reason: "Topic picked. Writer, you're up." };
    case "creator":
      if (v.drafts.length > 0 && v.drafts.every(belowBar) && v.budget.regenerations < MAX_REGENERATIONS) {
        return { next: "creator", action: "regenerate", reason: "Every draft is below the Critic's bar. Asking for a fresh set.", feedback: regenerationFeedback(v.drafts) };
      }
      return { next: "gateA", action: "route", reason: "Drafts are scored. Sending them to you." };
    case "gateA":
      if (v.route === "producer") return { next: "producer", action: "route", reason: "Script approved. Voice and Render, go." };
      if (v.route === "creator") return { next: "creator", action: "route", reason: "You asked for changes. Back to the Writer." };
      if (v.route === "gateA") return { next: "gateA", action: "route", reason: "That decision didn't apply. Waiting for another." };
      return { next: "end", action: "reject", reason: "You rejected the run. Standing the crew down." };
    case "producer":
      return v.route === "creator"
        ? { next: "creator", action: "route", reason: "The voiceover ran long. Writer, trim it." }
        : { next: "gateB", action: "route", reason: "The Short is rendered. Over to you." };
    case "gateB":
      if (v.route === "publisher") return { next: "publisher", action: "route", reason: "Video approved. Publisher, upload it." };
      if (v.route === "gateB") return { next: "gateB", action: "route", reason: "That decision didn't apply. Waiting for another." };
      return { next: "creator", action: "route", reason: "You sent it back. Writer, revise." };
    case "publisher":
      return v.uploadResult?.pendingPublic
        ? { next: "end", action: "finish", reason: "Uploaded privately. It waits for your AI-label confirmation before going public." }
        : { next: "end", action: "finish", reason: "Uploaded. Run complete." };
  }
}

export class GuardrailViolation extends Error {
  override readonly name = "GuardrailViolation";
}

const ALLOWED: Record<Step, Next[]> = {
  scout: ["pick", "creator", "scout", "end"],
  pick: ["creator", "pick"],
  creator: ["gateA", "creator", "end"],
  gateA: ["producer", "creator", "gateA", "end"],
  producer: ["gateB", "creator", "producer", "end"],
  gateB: ["publisher", "creator", "gateB", "end"],
  publisher: ["end", "publisher"],
};

/**
 * Locked in code, whatever the Director decides: only listed moves are allowed, production needs your
 * gate A approval, and publishing needs your gate B decision.
 */
export function assertTransition(from: Step, to: Next, v: Pick<DirectorView, "approvedDraftId" | "publishDecision">): void {
  if (!ALLOWED[from].includes(to)) throw new GuardrailViolation(`The Director tried to move from ${from} to ${to}, which isn't allowed.`);
  if (to === "producer" && !v.approvedDraftId) throw new GuardrailViolation("Production needs your gate A approval first.");
  if (to === "publisher" && !v.publishDecision) throw new GuardrailViolation("Publishing needs your gate B decision first.");
}
