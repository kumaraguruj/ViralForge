import { describe, expect, it, vi } from "vitest";
import type { ChannelRow } from "@viralforge/db";
import type { LlmPort, StructuredArgs } from "../../../llm/port";
import type { ContentDraft, DraftScores, TrendCandidate } from "../../../schemas";
import { generateDrafts, type GeneratedDraft } from "../creator";

const candidate: TrendCandidate = {
  id: "youtube:abc", source: "youtube", sourceUrl: "https://www.youtube.com/watch?v=abc",
  title: "Office WiFi quits mid-call", summary: "A clip of a router dying during a client call.",
  publishedAt: "2026-12-03T08:00:00Z", metrics: { views: 1 }, velocity: 1, engagementRate: 0.1,
  crossSourceCount: 1, viralScore: 3, safetyFlags: [], factCheck: { status: "unchecked", evidenceUrls: [] },
};
const channel = { language: "ta", tonePresets: ["sarcastic", "deadpan", "desi-relatable"], allowTanglish: false } as ChannelRow;

const gen = (angle: string): GeneratedDraft => ({
  angle,
  hook: "WiFi போனா வேலையும் போகும்",
  script: [
    { voiceLine: "மீட்டிங் ஆரம்பிச்சதும் ரௌட்டர் ரிட்டையர் ஆயிடுச்சு", onScreenText: "ரௌட்டர் ரிட்டையர்", visualPrompt: "router with a pension card", punchline: true },
    { voiceLine: "கிளையண்ட் இப்போ நம்மள ஒரு ஸ்டில் போட்டோனு நினைக்கிறார்", onScreenText: "ஸ்டில் போட்டோ", visualPrompt: "frozen video call" },
  ],
  title: "WiFi quit before I could",
  description: "Office WiFi has better timing than any comedian.",
  hashtags: ["#officelife"],
  tags: ["office wifi"],
  thumbnailText: "WiFi ரிட்டையர்",
  riskNotes: [],
});
const good: DraftScores = { hook: 8, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 };
const weakHook: DraftScores = { ...good, hook: 3 };

/** Answers by tool name from per-tool queues so tests can script each call. */
function scriptedLlm(script: Record<string, unknown[]>) {
  const calls: StructuredArgs<unknown>[] = [];
  const structured = vi.fn(async (args: StructuredArgs<unknown>) => {
    calls.push(args);
    const queue = script[args.toolName];
    if (!queue || queue.length === 0) throw new Error(`no scripted answer for ${args.toolName}`);
    return { value: queue.shift(), inputTokens: 10, outputTokens: 10, costUsd: 0.001 };
  });
  return { llm: { structured } as unknown as LlmPort, structured, calls };
}

let n = 0;
const deps = (llm: LlmPort) => ({ llm, newId: () => `d${++n}` });

describe("generateDrafts", () => {
  it("returns 3 drafts with distinct angles and tones cycled from the channel", async () => {
    const { llm } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }], critique_draft: [good, good, good] });
    const drafts = await generateDrafts(deps(llm), { candidate, channel });
    expect(drafts).toHaveLength(3);
    expect(new Set(drafts.map((d) => d.angle)).size).toBe(3);
    expect(drafts.map((d) => d.tone)).toEqual(["sarcastic", "deadpan", "desi-relatable"]);
    expect(drafts[0]).toMatchObject({ language: "ta", sourceAttribution: candidate.sourceUrl, scores: good, punchlineCount: 1 });
  });

  it("computes duration and beat timings in code at 2.4 Tamil words per second", async () => {
    const { llm } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }], critique_draft: [good, good, good] });
    const [d] = await generateDrafts(deps(llm), { candidate, channel });
    expect(d!.script[0]!.t).toBe(0);
    expect(d!.script[1]!.t).toBeCloseTo(5 / 2.4, 5);
    expect(d!.estDurationSec).toBeCloseTo(12 / 2.4, 5);
  });

  it("regenerates a draft scoring hook=3 exactly once", async () => {
    const { llm, structured } = scriptedLlm({
      write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }],
      critique_draft: [weakHook, good, good, good],
      write_draft: [gen("a2")],
    });
    const drafts = await generateDrafts(deps(llm), { candidate, channel });
    expect(structured).toHaveBeenCalledTimes(6);
    expect(drafts[0]!.angle).toBe("a2");
  });

  it("keeps the second attempt and notes low scores when it is still weak", async () => {
    const { llm } = scriptedLlm({
      write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }],
      critique_draft: [weakHook, weakHook, good, good], // draft 0 twice (before and after its regeneration), then drafts 1 and 2
      write_draft: [gen("a2")],
    });
    const drafts = await generateDrafts(deps(llm), { candidate, channel });
    expect(drafts[0]!.riskNotes).toContain("Below threshold after one regeneration: hook 3");
  });

  it("zeroes originality when the script copies the source text", async () => {
    const copy = { ...gen("a"), script: [{ voiceLine: candidate.summary, onScreenText: "", visualPrompt: "x" }] };
    const { llm } = scriptedLlm({
      write_drafts: [{ drafts: [copy, gen("b"), gen("c")] }],
      critique_draft: [good, good, good, good],
      write_draft: [copy],
    });
    const drafts = await generateDrafts(deps(llm), { candidate, channel });
    expect(drafts[0]!.scores.originality).toBe(0);
    expect(drafts[0]!.originalityScore).toBe(0);
  });

  it("rewrite with `only` returns exactly one draft keeping its id, with feedback in the prompt", async () => {
    const previous = { id: "keep-me", tone: "deadpan" } as ContentDraft;
    const { llm, calls } = scriptedLlm({ write_draft: [gen("r")], critique_draft: [good] });
    const drafts = await generateDrafts(deps(llm), { candidate, channel, feedback: "make the ending sharper", only: { draftId: "keep-me", previous } });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ id: "keep-me", tone: "deadpan", angle: "r" });
    expect(calls[0]!.user).toContain("make the ending sharper");
  });

  it("reports each critique and regeneration", async () => {
    const { llm } = scriptedLlm({
      write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }],
      critique_draft: [weakHook, good, good, good],
      write_draft: [gen("a2")],
    });
    const onEvent = vi.fn();
    await generateDrafts({ ...deps(llm), onEvent }, { candidate, channel });
    const types = onEvent.mock.calls.map((c) => c[0]);
    expect(types[0]).toEqual({ type: "critique", index: 0, scores: weakHook });
    expect(types[1]).toEqual({ type: "regenerating", index: 0, reasons: ["hook 3"] });
    expect(types[2]).toEqual({ type: "critique", index: 0, scores: good });
    expect(types.filter((t) => t.type === "critique")).toHaveLength(4);
  });

  it("allows Tanglish only when the channel allows it", async () => {
    const { llm, calls } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }], critique_draft: [good, good, good] });
    await generateDrafts(deps(llm), { candidate, channel });
    expect(calls[0]!.system).toMatch(/Do not use Tanglish/);
  });
});
