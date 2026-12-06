import { describe, expect, it } from "vitest";
import { localInputToUtcIso, utcToLocalInput } from "../lib/local-time";

describe("Gate B publish time in the channel's time zone", () => {
  it("reads the picker's value as wall-clock time in the zone", () => {
    expect(localInputToUtcIso("2026-12-07T18:30", "Asia/Kolkata")).toBe("2026-12-07T13:00:00.000Z");
    expect(localInputToUtcIso("2026-07-15T09:00", "America/New_York")).toBe("2026-07-15T13:00:00.000Z");
  });
  it("fills the picker with an instant shown in the zone", () => {
    expect(utcToLocalInput(new Date("2026-12-07T13:00:00Z"), "Asia/Kolkata")).toBe("2026-12-07T18:30");
    expect(utcToLocalInput(new Date("2026-01-15T14:00:00Z"), "America/New_York")).toBe("2026-01-15T09:00");
  });
});
