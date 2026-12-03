import { describe, expect, it } from "vitest";
import { generateDrafts } from "../../agents/creator";
import { classifySafety } from "../../safety";
import { createFakeLlm } from "../fake-port";

describe("fake LLM", () => {
  it("drives the creator end to end with valid, deterministic drafts", async () => {
    const llm = createFakeLlm();
    const candidate = {
      id: "youtube:x", source: "youtube" as const, sourceUrl: "https://www.youtube.com/watch?v=x", title: "Metro escalator", summary: "",
      publishedAt: "2026-12-03T08:00:00Z", metrics: {}, velocity: 1, engagementRate: 0, crossSourceCount: 1, viralScore: 1,
      safetyFlags: [], factCheck: { status: "unchecked" as const, evidenceUrls: [] },
    };
    const drafts = await generateDrafts({ llm }, { candidate, channel: { language: "ta", tonePresets: ["sarcastic"], allowTanglish: false } });
    expect(drafts).toHaveLength(3);
    expect(drafts.every((d) => d.riskNotes.length === 0)).toBe(true);
  });

  it("marks topics safe", async () => {
    await expect(classifySafety(createFakeLlm(), { title: "Bengaluru traffic meme", summary: "" }, ["politics"])).resolves.toEqual({ safe: true, flags: [] });
  });
});
