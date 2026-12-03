export type ActivityEvent = {
  runId: string;
  node: string;
  kind: "start" | "end" | "tool" | "error" | "gate";
  message: string;
  latencyMs?: number;
  costUsd?: number;
};

export type Emit = (e: ActivityEvent) => Promise<void>;
