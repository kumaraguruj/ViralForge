import type { AgentId } from "./agents";

export type ActivityEvent = {
  runId: string;
  node: string;
  /** Which worker this belongs to in the UI ("you" = a gate waiting on the human). */
  agent?: AgentId;
  kind: "start" | "progress" | "end" | "tool" | "error" | "gate";
  message: string;
  latencyMs?: number;
  costUsd?: number;
  /** Structured extras the UI renders: progress counts, scores, durations, tool details. */
  detail?: Record<string, unknown>;
};

export type Emit = (e: ActivityEvent) => Promise<void>;
