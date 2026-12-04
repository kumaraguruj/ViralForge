import type { RunStatus } from "@viralforge/db";
import { cn } from "@/lib/cn";

const LABEL: Record<RunStatus, string> = {
  scouting: "Scouting", awaiting_pick: "Your turn: pick a topic", drafting: "Writing", awaiting_gate_a: "Your turn: approve a script",
  producing: "Producing", awaiting_gate_b: "Your turn: approve the video", publishing: "Publishing", done: "Uploaded",
  failed: "Stopped", blocked: "Blocked", rejected: "Rejected",
};

export function StatusPill({ status }: { status: RunStatus }) {
  const yours = status.startsWith("awaiting");
  const busy = ["scouting", "drafting", "producing", "publishing"].includes(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        yours && "border-pink-500/40 bg-pink-500/10 text-pink-600 dark:text-pink-300",
        busy && "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-200",
        status === "done" && "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
        (status === "failed" || status === "blocked") && "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300",
        status === "rejected" && "border-[var(--line)] text-[var(--ink-soft)]",
      )}
    >
      {(yours || busy) && <span className={cn("size-1.5 rounded-full", yours ? "animate-pulse bg-pink-500" : "animate-pulse bg-violet-500")} />}
      {LABEL[status]}
    </span>
  );
}
