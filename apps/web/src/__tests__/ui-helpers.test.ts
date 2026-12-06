import { describe, expect, it } from "vitest";
import { criticSummary, filterCommands, radarPoint, sweepDelay } from "../lib/ui-helpers";

describe("criticSummary", () => {
  it("names the strongest and weakest scores and the risk level", () => {
    expect(criticSummary({ hook: 9, jokeDensity: 6, clarity: 8, originality: 7, policyRisk: 1 })).toBe("Strongest: hook (9). Weakest: jokes (6). Policy risk is low.");
  });
  it("calls out high policy risk", () => {
    expect(criticSummary({ hook: 7, jokeDensity: 7, clarity: 7, originality: 7, policyRisk: 6 })).toMatch(/Policy risk is high \(6\)/);
  });
});

describe("radarPoint", () => {
  it("puts the top score nearest the centre and stays inside the radar", () => {
    const top = radarPoint(0, 10, 10, 100);
    const low = radarPoint(1, 1, 10, 100);
    const r = (p: { x: number; y: number }) => Math.hypot(p.x - 100, p.y - 100);
    expect(r(top)).toBeLessThan(r(low));
    expect(r(low)).toBeLessThanOrEqual(100);
  });
  it("spreads close scores across the radius using the min-max range", () => {
    const r = (p: { x: number; y: number }) => Math.hypot(p.x - 100, p.y - 100);
    const best = radarPoint(0, 1.38, 1.38, 100, 1.15);
    const worst = radarPoint(1, 1.15, 1.38, 100, 1.15);
    expect(r(worst) - r(best)).toBeGreaterThan(60);
  });

  it("spreads consecutive points around the circle", () => {
    const a = radarPoint(0, 5, 10, 100);
    const b = radarPoint(1, 5, 10, 100);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20);
  });
});

describe("filterCommands", () => {
  const cmds = [{ id: "run", label: "Find trends now", keywords: ["start", "scan"] }, { id: "trends", label: "Go to Trends", keywords: ["radar"] }];
  it("matches label words and keywords, case-insensitively, in any order", () => {
    expect(filterCommands(cmds, "SCAN").map((c) => c.id)).toEqual(["run"]);
    expect(filterCommands(cmds, "trends go").map((c) => c.id)).toEqual(["trends"]);
    expect(filterCommands(cmds, "").length).toBe(2);
  });
});

describe("sweepDelay", () => {
  it("times each blip to the moment the clockwise beam (starting at 3 o'clock) reaches it", () => {
    expect(sweepDelay(10, 0, 4)).toBeCloseTo(0, 5); // straight right
    expect(sweepDelay(0, 10, 4)).toBeCloseTo(1, 5); // straight down: a quarter turn later
    expect(sweepDelay(-10, 0, 4)).toBeCloseTo(2, 5); // left
    expect(sweepDelay(0, -10, 4)).toBeCloseTo(3, 5); // up
  });
});
