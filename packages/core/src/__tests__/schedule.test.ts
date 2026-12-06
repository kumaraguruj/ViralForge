import { describe, expect, it } from "vitest";
import { isValidTimezone, nextRuns, scheduleCrons, zonedToUtc, type ChannelSchedule } from "../schedule";

const s = (over: Partial<ChannelSchedule> = {}): ChannelSchedule => ({ enabled: true, days: [1, 2, 3, 4, 5], times: ["08:00", "18:30"], timezone: "Asia/Kolkata", ...over });

describe("zonedToUtc", () => {
  it("turns a wall-clock time in a zone into the right instant", () => {
    expect(zonedToUtc(2026, 12, 7, 8, 0, "Asia/Kolkata").toISOString()).toBe("2026-12-07T02:30:00.000Z");
    expect(zonedToUtc(2026, 12, 7, 8, 0, "UTC").toISOString()).toBe("2026-12-07T08:00:00.000Z");
  });
  it("follows daylight saving", () => {
    expect(zonedToUtc(2026, 1, 15, 9, 0, "America/New_York").toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(zonedToUtc(2026, 7, 15, 9, 0, "America/New_York").toISOString()).toBe("2026-07-15T13:00:00.000Z");
  });
});

describe("scheduleCrons", () => {
  it("makes one job scheduler per start time, on the chosen days, in the channel's zone", () => {
    expect(scheduleCrons("ch1", s())).toEqual([
      { key: "run:ch1:08:00", pattern: "0 8 * * 1,2,3,4,5", tz: "Asia/Kolkata" },
      { key: "run:ch1:18:30", pattern: "30 18 * * 1,2,3,4,5", tz: "Asia/Kolkata" },
    ]);
  });
  it("makes none when the schedule is off or empty", () => {
    expect(scheduleCrons("ch1", s({ enabled: false }))).toEqual([]);
    expect(scheduleCrons("ch1", s({ days: [] }))).toEqual([]);
    expect(scheduleCrons("ch1", s({ times: [] }))).toEqual([]);
  });
});

describe("nextRuns", () => {
  // Sunday 6 Dec 2026, 07:00 in Kolkata.
  const now = new Date("2026-12-06T01:30:00Z");

  it("lists the next start times in order, skipping days that aren't scheduled", () => {
    expect(nextRuns(s(), now, 3).map((d) => d.toISOString())).toEqual([
      "2026-12-07T02:30:00.000Z", // Mon 08:00 IST
      "2026-12-07T13:00:00.000Z", // Mon 18:30 IST
      "2026-12-08T02:30:00.000Z", // Tue 08:00 IST
    ]);
  });

  it("includes a time later today and skips one already gone", () => {
    const everyDay = s({ days: [0, 1, 2, 3, 4, 5, 6], times: ["06:00", "09:00"] });
    expect(nextRuns(everyDay, now, 1)[0]!.toISOString()).toBe("2026-12-06T03:30:00.000Z");
  });

  it("is empty when the schedule is off", () => {
    expect(nextRuns(s({ enabled: false }), now, 3)).toEqual([]);
  });
});

describe("isValidTimezone", () => {
  it("accepts IANA zones and rejects anything else", () => {
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("America/New_York")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    expect(isValidTimezone("")).toBe(false);
  });
});
