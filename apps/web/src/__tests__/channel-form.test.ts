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
  timezone: "Asia/Kolkata",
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
        scheduleEnabled: false,
        scheduleDays: [],
        scheduleTimes: [],
        timezone: "Asia/Kolkata",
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

describe("parseChannelForm: schedule", () => {
  const on = { ...base, scheduleEnabled: "on", scheduleDays: ["1", "3", "5"], scheduleTimes: ["18:30", "08:00", "08:00", ""] };

  it("parses days and times, sorting and de-duplicating the times", () => {
    expect(parseChannelForm(form(on))).toMatchObject({ ok: true, data: { scheduleEnabled: true, scheduleDays: [1, 3, 5], scheduleTimes: ["08:00", "18:30"], timezone: "Asia/Kolkata" } });
  });

  it("needs at least one day and one time when it's switched on", () => {
    expect(parseChannelForm(form({ ...on, scheduleDays: [] }))).toMatchObject({ ok: false, message: expect.stringMatching(/day/) });
    expect(parseChannelForm(form({ ...on, scheduleTimes: [""] }))).toMatchObject({ ok: false, message: expect.stringMatching(/time/) });
  });

  it("rejects a bad time, a bad day, too many times and an unknown time zone", () => {
    expect(parseChannelForm(form({ ...on, scheduleTimes: ["25:00"] }))).toMatchObject({ ok: false, message: expect.stringMatching(/time/i) });
    expect(parseChannelForm(form({ ...on, scheduleDays: ["9"] }))).toMatchObject({ ok: false, message: expect.stringMatching(/day/i) });
    expect(parseChannelForm(form({ ...on, scheduleTimes: ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"] }))).toMatchObject({ ok: false, message: expect.stringMatching(/6 start times/) });
    expect(parseChannelForm(form({ ...on, timezone: "Mars/Olympus" }))).toMatchObject({ ok: false, message: expect.stringMatching(/time zone/i) });
  });

  it("keeps the days and times you set even while the schedule is off", () => {
    expect(parseChannelForm(form({ ...on, scheduleEnabled: "" }))).toMatchObject({ ok: true, data: { scheduleEnabled: false, scheduleDays: [1, 3, 5], scheduleTimes: ["08:00", "18:30"] } });
  });
});

describe("renderCta", () => {
  it("puts the channel name into the sign-off", () => {
    expect(renderCta("Subscribe to {channel}! {channel} rocks", "GoViralAI")).toBe("Subscribe to GoViralAI! GoViralAI rocks");
    expect(renderCta("", "GoViralAI")).toBe("");
  });
});
