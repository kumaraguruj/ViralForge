import { describe, expect, it } from "vitest";
import { ContentDraft, GateADecision, parseGateBDecision, TrendCandidate } from "../index";

const validDraft = {
  id: "d1",
  angle: "sarcastic take on traffic",
  tone: "sarcastic",
  hook: "சென்னை டிராஃபிக் ஒரு யோகா வகுப்பு",
  script: [{ t: 0, voiceLine: "வணக்கம்", onScreenText: "வணக்கம்", visualPrompt: "traffic jam gradient" }],
  punchlineCount: 3,
  title: "Chennai traffic is basically meditation",
  description: "A sarcastic look.",
  hashtags: ["#chennai"],
  tags: ["chennai traffic"],
  thumbnailText: "டிராஃபிக் தியானம்",
  estDurationSec: 52,
  language: "ta",
  sourceAttribution: "https://www.youtube.com/watch?v=abc",
  originalityScore: 8,
  scores: { hook: 7, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 },
  riskNotes: [],
};
const meta = { title: "t", description: "d", tags: [] };

describe("ContentDraft", () => {
  it("accepts a valid draft", () => {
    expect(ContentDraft.safeParse(validDraft).success).toBe(true);
  });
  it("rejects a 9-word hook", () => {
    expect(ContentDraft.safeParse({ ...validDraft, hook: "ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது" }).success).toBe(false);
  });
  it("rejects a 61-char title", () => {
    expect(ContentDraft.safeParse({ ...validDraft, title: "x".repeat(61) }).success).toBe(false);
  });
});

describe("TrendCandidate", () => {
  it("requires factCheck status from the enum", () => {
    const base = {
      id: "yt:abc", source: "youtube", sourceUrl: "https://www.youtube.com/watch?v=abc", title: "t", summary: "s",
      publishedAt: "2026-12-03T10:00:00Z", metrics: { views: 1 }, velocity: 1, engagementRate: 0.1,
      crossSourceCount: 1, viralScore: 1, safetyFlags: [], factCheck: { status: "maybe", evidenceUrls: [] },
    };
    expect(TrendCandidate.safeParse(base).success).toBe(false);
    expect(TrendCandidate.safeParse({ ...base, factCheck: { status: "unchecked", evidenceUrls: [] } }).success).toBe(true);
  });
});

describe("gate decisions", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  it("rejects a schedule less than 15 minutes ahead", () => {
    expect(() => parseGateBDecision({ type: "schedule", publishAtUtc: "2026-12-03T10:10:00Z", meta }, now)).toThrow(/at least 15 minutes/);
  });
  it("rejects a schedule in the past", () => {
    expect(() => parseGateBDecision({ type: "schedule", publishAtUtc: "2026-12-02T10:10:00Z", meta }, now)).toThrow(/at least 15 minutes/);
  });
  it("accepts a schedule 16 minutes ahead", () => {
    expect(parseGateBDecision({ type: "schedule", publishAtUtc: "2026-12-03T10:16:00Z", meta }, now).type).toBe("schedule");
  });
  it("requires feedback on rewrite", () => {
    expect(GateADecision.safeParse({ type: "rewrite", draftId: "d1" }).success).toBe(false);
    expect(GateADecision.safeParse({ type: "rewrite", draftId: "d1", feedback: "more punch" }).success).toBe(true);
  });
});
