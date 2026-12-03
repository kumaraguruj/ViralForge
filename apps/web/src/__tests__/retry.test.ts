import { describe, expect, it } from "vitest";
import { canResume } from "../lib/retry";

const now = new Date("2026-12-03T10:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);

describe("canResume", () => {
  it("allows a failed run", () => {
    expect(canResume({ status: "failed", updatedAt: ago(0) }, now)).toBe(true);
  });
  it("allows an in-progress run that has been silent for 15 minutes (its worker died)", () => {
    expect(canResume({ status: "producing", updatedAt: ago(16) }, now)).toBe(true);
    expect(canResume({ status: "publishing", updatedAt: ago(16) }, now)).toBe(true);
  });
  it("refuses an in-progress run that is still moving", () => {
    expect(canResume({ status: "producing", updatedAt: ago(3) }, now)).toBe(false);
  });
  it("refuses gates, finished runs and blocked runs", () => {
    for (const status of ["awaiting_gate_a", "done", "rejected", "blocked"] as const) expect(canResume({ status, updatedAt: ago(60) }, now)).toBe(false);
  });
});
