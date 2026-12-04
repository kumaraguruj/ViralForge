import { describe, expect, it } from "vitest";
import type { ContentDraft, TrendCandidate } from "../../schemas";
import { assertTransition, canRetry, decideNext, GuardrailViolation, type DirectorView } from "../director";

const cand = { id: "c1" } as TrendCandidate;
const draft = (low: boolean) => ({ id: Math.random().toString(), riskNotes: low ? ["Below threshold after one regeneration: hook 4"] : [], scores: { hook: low ? 4 : 8, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 } }) as unknown as ContentDraft;

const base: DirectorView = {
  candidates: [cand],
  selectedCandidateId: null,
  drafts: [],
  approvedDraftId: null,
  publishDecision: null,
  uploadResult: null,
  route: null,
  budget: { retries: {}, rescans: 0, regenerations: 0 },
};

describe("decideNext", () => {
  it("sends a scan with topics to your pick", () => {
    expect(decideNext("scout", base)).toMatchObject({ next: "pick", action: "route" });
  });
  it("skips the pick when a topic was preselected", () => {
    expect(decideNext("scout", { ...base, selectedCandidateId: "c1" })).toMatchObject({ next: "creator" });
  });
  it("rescans once when no safe topics came back, then stops", () => {
    expect(decideNext("scout", { ...base, candidates: [] })).toMatchObject({ next: "scout", action: "rescan" });
    expect(decideNext("scout", { ...base, candidates: [], budget: { ...base.budget, rescans: 1 } })).toMatchObject({ next: "end", action: "fail" });
  });
  it("asks the writer to regenerate once when every draft is below the bar, with feedback", () => {
    const d = decideNext("creator", { ...base, selectedCandidateId: "c1", drafts: [draft(true), draft(true), draft(true)] });
    expect(d).toMatchObject({ next: "creator", action: "regenerate" });
    expect(d.feedback).toMatch(/hook/);
    expect(decideNext("creator", { ...base, selectedCandidateId: "c1", drafts: [draft(true), draft(true), draft(true)], budget: { ...base.budget, regenerations: 1 } })).toMatchObject({ next: "gateA" });
  });
  it("sends good drafts to gate A", () => {
    expect(decideNext("creator", { ...base, selectedCandidateId: "c1", drafts: [draft(false), draft(true), draft(false)] })).toMatchObject({ next: "gateA" });
  });
  it("follows your gate decisions", () => {
    expect(decideNext("gateA", { ...base, route: "producer", approvedDraftId: "d" })).toMatchObject({ next: "producer" });
    expect(decideNext("gateA", { ...base, route: "creator" })).toMatchObject({ next: "creator" });
    expect(decideNext("gateA", { ...base, route: "end" })).toMatchObject({ next: "end", action: "reject" });
    expect(decideNext("gateB", { ...base, route: "publisher" })).toMatchObject({ next: "publisher" });
  });
  it("finishes after the publisher", () => {
    expect(decideNext("publisher", base)).toMatchObject({ next: "end", action: "finish" });
  });
});

describe("assertTransition (locked guardrails)", () => {
  it("never lets the run reach the publisher without your gate B decision", () => {
    expect(() => assertTransition("producer", "publisher", base)).toThrow(GuardrailViolation);
    expect(() => assertTransition("gateB", "publisher", { ...base, publishDecision: null })).toThrow(/gate B/);
  });
  it("never lets the run reach production without your gate A approval", () => {
    expect(() => assertTransition("creator", "producer", base)).toThrow(GuardrailViolation);
    expect(() => assertTransition("gateA", "producer", { ...base, approvedDraftId: null })).toThrow(/gate A/);
  });
  it("allows the normal path", () => {
    expect(() => assertTransition("gateA", "producer", { ...base, approvedDraftId: "d" })).not.toThrow();
    expect(() => assertTransition("gateB", "publisher", { ...base, publishDecision: { type: "private", meta: { title: "t", description: "", tags: [] } } })).not.toThrow();
  });
});

describe("canRetry", () => {
  it("retries a work step once and never retries a gate", () => {
    expect(canRetry("producer", base.budget)).toBe(true);
    expect(canRetry("producer", { ...base.budget, retries: { producer: 1 } })).toBe(false);
    expect(canRetry("gateA", base.budget)).toBe(false);
  });
});
