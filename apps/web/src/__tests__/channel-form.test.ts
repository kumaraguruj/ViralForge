import { describe, expect, it } from "vitest";
import { parseChannelForm, renderCta } from "../lib/channel-form";

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const base = {
  handle: "@GoViralAI",
  displayName: "GoViralAI",
  composioConnectedAccountId: "",
  voiceId: "",
  regionCode: "in",
  language: "ta",
  nicheKeywords: "cricket, Tamil cinema ,, tech",
  bannedTopics: "politics, religion",
  tonePresets: ["sarcastic", "deadpan"],
  closingCta: "  Comment below and subscribe to {channel}!  ",
  topicsMode: "only",
};

describe("parseChannelForm", () => {
  it("parses every channel setting, trimming lists and the sign-off", () => {
    const r = parseChannelForm(form(base));
    expect(r).toEqual({
      ok: true,
      data: {
        handle: "@GoViralAI",
        displayName: "GoViralAI",
        composioConnectedAccountId: null,
        voiceId: null,
        regionCode: "IN",
        language: "ta",
        nicheKeywords: ["cricket", "Tamil cinema", "tech"],
        bannedTopics: ["politics", "religion"],
        tonePresets: ["sarcastic", "deadpan"],
        allowTanglish: false,
        closingCta: "Comment below and subscribe to {channel}!",
        topicsOnly: true,
      },
    });
  });

  it("adds the @ to a handle typed without it", () => {
    expect(parseChannelForm(form({ ...base, handle: "MyComedyHub" }))).toMatchObject({ ok: true, data: { handle: "@MyComedyHub" } });
  });

  it("rejects a handle YouTube wouldn't accept, with a message that says why", () => {
    for (const bad of ["@ab", "@has space", "@" + "x".repeat(31), "@emoji😀"]) {
      const r = parseChannelForm(form({ ...base, handle: bad }));
      expect(r.ok).toBe(false);
      expect(!r.ok && r.message).toMatch(/Handle/);
    }
  });

  it("needs at least one tone and a channel name", () => {
    expect(parseChannelForm(form({ ...base, tonePresets: [] }))).toMatchObject({ ok: false, message: expect.stringMatching(/tone/i) });
    expect(parseChannelForm(form({ ...base, displayName: "  " }))).toMatchObject({ ok: false, message: expect.stringMatching(/name/i) });
  });

  it("treats 'only these topics' without any topics as a mistake", () => {
    expect(parseChannelForm(form({ ...base, nicheKeywords: "" }))).toMatchObject({ ok: false, message: expect.stringMatching(/topic/i) });
    expect(parseChannelForm(form({ ...base, nicheKeywords: "", topicsMode: "prefer" }))).toMatchObject({ ok: true, data: { topicsOnly: false, nicheKeywords: [] } });
  });

  it("caps the sign-off so it can't eat the Short's runtime", () => {
    expect(parseChannelForm(form({ ...base, closingCta: "x".repeat(161) }))).toMatchObject({ ok: false, message: expect.stringMatching(/Closing/) });
  });
});

describe("renderCta", () => {
  it("puts the channel name into the sign-off", () => {
    expect(renderCta("Subscribe to {channel}! {channel} rocks", "GoViralAI")).toBe("Subscribe to GoViralAI! GoViralAI rocks");
    expect(renderCta("", "GoViralAI")).toBe("");
  });
});
