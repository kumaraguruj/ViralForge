import type { RunStatus } from "@viralforge/db";

const IN_PROGRESS: RunStatus[] = ["scouting", "drafting", "producing", "publishing"];
/** Longer than the slowest step (a render) between status updates. */
export const STALE_AFTER_MS = 15 * 60_000;

/** Resume is offered for failed runs and for in-progress runs whose worker went silent (crash, lost job). */
export function canResume(run: { status: RunStatus; updatedAt: Date }, now: Date): boolean {
  if (run.status === "failed") return true;
  return IN_PROGRESS.includes(run.status) && now.getTime() - run.updatedAt.getTime() > STALE_AFTER_MS;
}
