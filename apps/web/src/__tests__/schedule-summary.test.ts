import { describe, expect, it } from "vitest";
import { scheduleSummary } from "../lib/schedule-summary";

const now = new Date("2026-12-06T01:30:00Z"); // Sun 07:00 in Kolkata
const ch = { scheduleEnabled: true, scheduleDays: [1], scheduleTimes: ["08:00"], timezone: "Asia/Kolkata", scheduleLast: null };

describe("scheduleSummary", () => {
  it("says when the next scheduled run starts, in the channel's time zone", () => {
    expect(scheduleSummary(ch, now)).toEqual({ state: "on", next: "Mon 7 Dec, 8:00 am", note: null });
  });

  it("tells you why the last start was skipped", () => {
    const skipped = { ...ch, scheduleLast: { at: "2026-12-05T02:30:00Z", outcome: "skipped" as const, reason: "The last run is still waiting for you" } };
    expect(scheduleSummary(skipped, now).note).toBe("Skipped Sat 5 Dec, 8:00 am: the last run is still waiting for you");
  });

  it("says nothing extra after a start that worked", () => {
    expect(scheduleSummary({ ...ch, scheduleLast: { at: "2026-12-05T02:30:00Z", outcome: "started" as const, runId: "r" } }, now).note).toBeNull();
  });

  it("reports an off schedule", () => {
    expect(scheduleSummary({ ...ch, scheduleEnabled: false }, now)).toEqual({ state: "off", next: null, note: null });
  });
});
