import { describe, expect, it } from "vitest";
import type { ContentDraft, TrendCandidate } from "../../schemas";
import { assertBrief, assertTransition, canRetry, decideNext, EMPTY_BUDGET, GuardrailViolation, type DirectorView } from "../director";

const cand = { id: "c1" } as TrendCandidate;
let n = 0;
const draft = (low: boolean, id = `d${++n}`) =>
  ({ id, riskNotes: low ? ["Below threshold: hook"] : [], scores: { hook: low ? 4 : 8, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 } }) as unknown as ContentDraft;

const base: DirectorView = {
  candidates: [cand],
  selectedCandidateId: null,
  drafts: [],
  pendingWrites: 0,
  critique: [],
  approvedDraftId: null,
  rewriteTarget: null,
  pendingFeedback: null,
  voiceover: null,
  voiceTooLong: null,
  videoReady: false,
  publishDecision: null,
  uploadResult: null,
  route: null,
  budget: EMPTY_BUDGET,
};

describe("decideNext: the Director starts every exchange", () => {
  it("starts the run by briefing the Scout", () => {
    expect(decideNext(null, base)).toMatchObject({ next: "scout", action: "route", brief: { to: "scout" } });
  });
  it("sends a scan with topics to your pick", () => {
    expect(decideNext("scout", base)).toMatchObject({ next: "pick", action: "route" });
  });
  it("briefs the Writer directly when a topic was preselected", () => {
    expect(decideNext("scout", { ...base, selectedCandidateId: "c1" })).toMatchObject({ next: "writer", brief: { to: "writer", writer: { mode: "fresh" } } });
  });
  it("rescans once when no safe topics came back, then stops", () => {
    expect(decideNext("scout", { ...base, candidates: [] })).toMatchObject({ next: "scout", action: "rescan" });
    expect(decideNext("scout", { ...base, candidates: [], budget: { ...EMPTY_BUDGET, rescans: 1 } })).toMatchObject({ next: "end", action: "fail" });
  });
  it("hands the Writer's drafts to the Critic, never straight to you", () => {
    expect(decideNext("writer", { ...base, pendingWrites: 3 })).toMatchObject({ next: "critic", brief: { to: "critic" } });
  });
  it("sends a weak draft back to the Writer once, with the Critic's reasons", () => {
    const weak = draft(true, "w1");
    const d = decideNext("critic", { ...base, drafts: [draft(false), weak, draft(false)], critique: [{ draftId: "w1", fails: ["hook", "clarity"] }] });
    expect(d).toMatchObject({ next: "writer", action: "redo", brief: { to: "writer", writer: { mode: "redo", items: [{ draftId: "w1", reason: "regenerate" }] } } });
    expect(d.brief!.writer!.mode === "redo" && d.brief!.writer!.items[0]!.instruction).toMatch(/hook, clarity/);
    expect(decideNext("critic", { ...base, drafts: [draft(false), weak], critique: [{ draftId: "w1", fails: ["hook"] }], budget: { ...EMPTY_BUDGET, redone: ["w1"] } })).toMatchObject({ next: "gateA" });
  });
  it("asks for a fresh set once when every draft is still below the bar", () => {
    const all = [draft(true, "a"), draft(true, "b"), draft(true, "c")];
    const v = { ...base, drafts: all, budget: { ...EMPTY_BUDGET, redone: ["a", "b", "c"] } };
    const d = decideNext("critic", v);
    expect(d).toMatchObject({ next: "writer", action: "regenerate", brief: { writer: { mode: "fresh" } } });
    expect(d.brief!.writer!.mode === "fresh" && d.brief!.writer!.feedback).toMatch(/hook/);
    expect(decideNext("critic", { ...v, budget: { ...v.budget, regenerations: 1 } })).toMatchObject({ next: "gateA" });
  });
  it("turns your gate A decision into a brief", () => {
    expect(decideNext("gateA", { ...base, route: "voice", approvedDraftId: "d" })).toMatchObject({ next: "voice", brief: { to: "voice", draftId: "d" } });
    expect(decideNext("gateA", { ...base, route: "writer", rewriteTarget: "d", pendingFeedback: "sharper" })).toMatchObject({
      next: "writer",
      brief: { writer: { mode: "redo", items: [{ draftId: "d", instruction: expect.stringContaining("sharper"), reason: "rewrite" }] } },
    });
    expect(decideNext("gateA", { ...base, route: "writer", pendingFeedback: "all new" })).toMatchObject({ brief: { writer: { mode: "fresh", feedback: "all new" } } });
    expect(decideNext("gateA", { ...base, route: "end" })).toMatchObject({ next: "end", action: "reject" });
  });
  it("sends a voiceover that ran long back to the Writer to trim, not to Render", () => {
    const d = decideNext("voice", { ...base, approvedDraftId: "d", voiceTooLong: { draftId: "d", durationSec: 61.2 } });
    expect(d).toMatchObject({ next: "writer", brief: { writer: { mode: "redo", items: [{ draftId: "d", instruction: "Voiceover was 61.2s; trim to ≤ 55 s." }] } } });
    expect(decideNext("voice", { ...base, approvedDraftId: "d", voiceover: { audioPath: "a", words: [], durationSec: 3 } })).toMatchObject({ next: "render", brief: { to: "render" } });
  });
  it("routes render to your final check and your gate B decision onward", () => {
    expect(decideNext("render", { ...base, videoReady: true })).toMatchObject({ next: "gateB" });
    expect(decideNext("gateB", { ...base, route: "publisher" })).toMatchObject({ next: "publisher", brief: { to: "publisher" } });
    expect(decideNext("gateB", { ...base, route: "writer", rewriteTarget: "d", pendingFeedback: "too slow" })).toMatchObject({ next: "writer", brief: { writer: { mode: "redo" } } });
  });
  it("finishes after the publisher, and holds for your AI-label check when YouTube refused it", () => {
    expect(decideNext("publisher", base)).toMatchObject({ next: "end", action: "finish" });
    expect(decideNext("publisher", { ...base, uploadResult: { pendingPublic: { type: "publishNow" } } as never })).toMatchObject({ next: "end", action: "hold" });
  });
});

describe("assertTransition (locked guardrails)", () => {
  it("never lets the run reach the publisher without your gate B decision", () => {
    expect(() => assertTransition("render", "publisher", base)).toThrow(GuardrailViolation);
    expect(() => assertTransition("gateB", "publisher", { ...base, publishDecision: null })).toThrow(/gate B/);
  });
  it("never lets the run reach Voice or Render without your gate A approval", () => {
    expect(() => assertTransition("critic", "voice", base)).toThrow(GuardrailViolation);
    expect(() => assertTransition("gateA", "voice", { ...base, approvedDraftId: null })).toThrow(/gate A/);
    expect(() => assertTransition("voice", "render", { ...base, approvedDraftId: null })).toThrow(/gate A/);
  });
  it("never shows you drafts the Critic hasn't scored", () => {
    expect(() => assertTransition("writer", "gateA", base)).toThrow(GuardrailViolation);
    expect(() => assertTransition("critic", "gateA", { ...base, pendingWrites: 1 })).toThrow(/Critic/);
  });
  it("allows the normal path", () => {
    expect(() => assertTransition(null, "scout", base)).not.toThrow();
    expect(() => assertTransition("gateA", "voice", { ...base, approvedDraftId: "d" })).not.toThrow();
    expect(() => assertTransition("gateB", "publisher", { ...base, publishDecision: { type: "private", meta: { title: "t", description: "", tags: [] } } })).not.toThrow();
  });
});

describe("assertBrief: an agent only works on the Director's brief", () => {
  it("refuses to run an agent the Director didn't brief", () => {
    expect(() => assertBrief("render", null)).toThrow(/Director/);
    expect(() => assertBrief("render", { to: "voice", task: "x" })).toThrow(/Director/);
    expect(assertBrief("render", { to: "render", task: "x" })).toMatchObject({ to: "render" });
  });
});

describe("canRetry", () => {
  it("retries a work step once and never retries a gate", () => {
    expect(canRetry("render", EMPTY_BUDGET)).toBe(true);
    expect(canRetry("render", { ...EMPTY_BUDGET, retries: { render: 1 } })).toBe(false);
    expect(canRetry("gateA", EMPTY_BUDGET)).toBe(false);
  });
});
