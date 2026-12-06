import type { DraftScores } from "@viralforge/core/schemas/index";

const NAMES: Record<Exclude<keyof DraftScores, "policyRisk">, string> = { hook: "hook", jokeDensity: "jokes", clarity: "clarity", originality: "originality" };

/** The Critic's one-line verdict on a draft. */
export function criticSummary(s: DraftScores): string {
  const entries = (Object.keys(NAMES) as (keyof typeof NAMES)[]).map((k) => [k, s[k]] as const);
  const best = entries.reduce((a, b) => (b[1] > a[1] ? b : a));
  const worst = entries.reduce((a, b) => (b[1] < a[1] ? b : a));
  const risk = s.policyRisk > 4 ? `Policy risk is high (${s.policyRisk}).` : "Policy risk is low.";
  return `Strongest: ${NAMES[best[0]]} (${best[1]}). Weakest: ${NAMES[worst[0]]} (${worst[1]}). ${risk}`;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Radar placement: stronger topics sit nearer the centre; the golden angle spreads them evenly.
 * Strength is scaled between the lowest and highest score shown, so close scores still spread out.
 */
export function radarPoint(i: number, score: number, top: number, radius: number, min = 0): { x: number; y: number } {
  const range = top - min;
  const strength = range > 0 ? Math.max(0, Math.min(1, (score - min) / range)) : 1;
  const r = radius * (0.18 + 0.78 * (1 - strength));
  const a = i * GOLDEN - Math.PI / 2;
  return { x: radius + r * Math.cos(a), y: radius + r * Math.sin(a) };
}

export type Command = { id: string; label: string; keywords?: string[] };

/** Every query word must appear in the label or keywords. */
export function filterCommands<C extends Command>(commands: C[], query: string): C[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  return commands.filter((c) => {
    const hay = [c.label, ...(c.keywords ?? [])].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Seconds into one sweep when a clockwise beam that starts at 3 o'clock reaches a point at (dx, dy) from the
 * centre (screen coordinates: y grows downward). Lets each blip appear and ping exactly as the beam passes.
 */
export function sweepDelay(dx: number, dy: number, periodSec: number): number {
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  return (deg / 360) * periodSec;
}
