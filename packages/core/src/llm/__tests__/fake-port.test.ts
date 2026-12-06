import { describe, expect, it } from "vitest";
import { scoreDraft, writeDrafts } from "../../agents/creator";
import { classifySafety } from "../../safety";
import { createFakeLlm } from "../fake-port";

describe("fake LLM", () => {
  it("drives the creator end to end with valid, deterministic drafts", async () => {
    const llm = createFakeLlm();
    const candidate = {
      id: "youtube:x", source: "youtube" as const, sourceUrl: "https://www.youtube.com/watch?v=x", title: "Metro escalator", summary: "",
      publishedAt: "2026-12-03T08:00:00Z", metrics: {}, velocity: 1, engagementRate: 0, crossSourceCount: 1, viralScore: 1,
      safetyFlags: [], factCheck: { status: "unchecked" as const, evidenceUrls: [] }, matchedTopics: [],
    };
    const written = await writeDrafts({ llm }, { candidate, channel: { language: "ta", tonePresets: ["sarcastic"], allowTanglish: false }, feedback: null });
    expect(written).toHaveLength(3);
    const scored = await Promise.all(written.map((w) => scoreDraft(llm, w, candidate)));
    expect(scored.every((r) => r.fails.length === 0 && r.draft.riskNotes.length === 0)).toBe(true);
  });

  it("marks topics safe", async () => {
    await expect(classifySafety(createFakeLlm(), { title: "Bengaluru traffic meme", summary: "" }, ["politics"])).resolves.toEqual({ safe: true, flags: [], topics: [] });
  });

  it("matches the channel's first topic, so topic filtering works in fake mode", async () => {
    await expect(classifySafety(createFakeLlm(), { title: "Traffic", summary: "" }, ["politics"], ["traffic", "tech"])).resolves.toMatchObject({ topics: ["traffic"] });
  });
});
