import { describe, expect, it, vi } from "vitest";
import type { ChannelRow } from "@viralforge/db";
import type { LlmPort, StructuredArgs } from "../../../llm/port";
import type { ContentDraft, DraftScores, TrendCandidate } from "../../../schemas";
import { rewriteDraft, scoreDraft, writeDrafts, type GeneratedDraft } from "../creator";

const candidate: TrendCandidate = {
  id: "youtube:abc", source: "youtube", sourceUrl: "https://www.youtube.com/watch?v=abc",
  title: "Office WiFi quits mid-call", summary: "A clip of a router dying during a client call.",
  publishedAt: "2026-12-03T08:00:00Z", metrics: { views: 1 }, velocity: 1, engagementRate: 0.1,
  crossSourceCount: 1, viralScore: 3, safetyFlags: [], factCheck: { status: "unchecked", evidenceUrls: [] }, matchedTopics: [],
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

describe("writeDrafts (the Writer)", () => {
  it("returns 3 unscored drafts with distinct angles and tones cycled from the channel", async () => {
    const { llm, structured } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] });
    const drafts = await writeDrafts(deps(llm), { candidate, channel, feedback: null });
    expect(drafts).toHaveLength(3);
    expect(structured).toHaveBeenCalledTimes(1);
    expect(new Set(drafts.map((d) => d.angle)).size).toBe(3);
    expect(drafts.map((d) => d.tone)).toEqual(["sarcastic", "deadpan", "desi-relatable"]);
    expect(drafts[0]).toMatchObject({ language: "ta", sourceAttribution: candidate.sourceUrl, punchlineCount: 1 });
    expect(drafts[0]).not.toHaveProperty("scores");
  });

  it("computes duration and beat timings in code at 2.4 Tamil words per second", async () => {
    const { llm } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] });
    const [d] = await writeDrafts(deps(llm), { candidate, channel, feedback: null });
    expect(d!.script[0]!.t).toBe(0);
    expect(d!.script[1]!.t).toBeCloseTo(5 / 2.4, 5);
    expect(d!.estDurationSec).toBeCloseTo(12 / 2.4, 5);
  });

  it("rewriteDraft keeps the draft's id and tone and puts the Director's instruction in the prompt", async () => {
    const previous = { id: "keep-me", tone: "deadpan", hook: "old hook", title: "old" } as ContentDraft;
    const { llm, calls } = scriptedLlm({ write_draft: [gen("r")] });
    const d = await rewriteDraft({ llm }, { candidate, channel, previous, instruction: "Editor feedback to apply: make the ending sharper" });
    expect(d).toMatchObject({ id: "keep-me", tone: "deadpan", angle: "r" });
    expect(calls[0]!.user).toContain("make the ending sharper");
    expect(calls[0]!.user).toContain("old hook");
  });

  it("allows Tanglish only when the channel allows it", async () => {
    const { llm, calls } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] });
    await writeDrafts(deps(llm), { candidate, channel, feedback: null });
    expect(calls[0]!.system).toMatch(/Do not use Tanglish/);
  });
});

describe("the channel's closing call to action", () => {
  const withCta = { ...channel, displayName: "GoViralAI", closingCta: "Comment below and subscribe to {channel}!" } as ChannelRow;

  it("ends every fresh draft with the sign-off, spoken and on screen, and counts it in the duration", async () => {
    const { llm, calls } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] });
    const drafts = await writeDrafts(deps(llm), { candidate, channel: withCta, feedback: null });
    for (const d of drafts) {
      const last = d.script.at(-1)!;
      expect(last).toMatchObject({ voiceLine: "Comment below and subscribe to GoViralAI!", onScreenText: "Comment below and subscribe to GoViralAI!", punchline: false });
      expect(d.script).toHaveLength(gen("a").script.length + 1);
      expect(d.estDurationSec).toBeCloseTo((12 + 6) / 2.4, 5);
    }
    expect(calls[0]!.system).toMatch(/sign-off is added after your last line/);
  });

  it("adds it to rewrites too, exactly once", async () => {
    const previous = { id: "p", tone: "deadpan", hook: "h", title: "t" } as ContentDraft;
    const { llm } = scriptedLlm({ write_draft: [gen("r")] });
    const d = await rewriteDraft({ llm }, { candidate, channel: withCta, previous, instruction: "shorter" });
    expect(d.script.filter((b) => b.voiceLine.includes("GoViralAI"))).toHaveLength(1);
  });

  it("adds nothing when the channel has no sign-off", async () => {
    const { llm, calls } = scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] });
    const [d] = await writeDrafts(deps(llm), { candidate, channel, feedback: null });
    expect(d!.script).toHaveLength(gen("a").script.length);
    expect(calls[0]!.system).not.toMatch(/sign-off/);
  });
});

describe("scoreDraft (the Critic)", () => {
  const written = async () => (await writeDrafts(deps(scriptedLlm({ write_drafts: [{ drafts: [gen("a"), gen("b"), gen("c")] }] }).llm), { candidate, channel, feedback: null }))[0]!;

  it("scores a draft and reports no failures when it clears the bar", async () => {
    const { llm } = scriptedLlm({ critique_draft: [good] });
    const r = await scoreDraft(llm, await written(), candidate);
    expect(r.fails).toEqual([]);
    expect(r.draft).toMatchObject({ scores: good, originalityScore: 8, riskNotes: [] });
  });

  it("names what failed and notes it on the draft, without rewriting anything itself", async () => {
    const { llm, structured } = scriptedLlm({ critique_draft: [weakHook] });
    const r = await scoreDraft(llm, await written(), candidate);
    expect(structured).toHaveBeenCalledTimes(1);
    expect(r.fails).toEqual(["hook 3"]);
    expect(r.draft.riskNotes).toContain("Below threshold: hook 3");
  });

  it("zeroes originality when the script copies the source text", async () => {
    const copy = { ...gen("a"), script: [{ voiceLine: candidate.summary, onScreenText: "", visualPrompt: "x" }] };
    const [w] = await writeDrafts(deps(scriptedLlm({ write_drafts: [{ drafts: [copy, gen("b"), gen("c")] }] }).llm), { candidate, channel, feedback: null });
    const r = await scoreDraft(scriptedLlm({ critique_draft: [good] }).llm, w!, candidate);
    expect(r.draft.scores.originality).toBe(0);
    expect(r.draft.originalityScore).toBe(0);
  });
});
