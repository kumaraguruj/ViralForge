"use client";

import { AlertTriangle, CircleCheck, Hand, Play, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

export type FeedItem = { id?: string; runId: string | null; node: string; kind: "start" | "end" | "tool" | "error" | "gate"; message: string; latencyMs?: number | null; createdAt?: string | Date | null };

const ICON = { start: Play, end: CircleCheck, tool: Wrench, error: AlertTriangle, gate: Hand } as const;

const time = (d?: string | Date | null) => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" }) : "");

/** Live feed: server-rendered history, then SSE (Postgres NOTIFY) appends at the top. */
export function ActivityFeed({ initial, runId, onEvent }: { initial: FeedItem[]; runId?: string; onEvent?: (e: FeedItem) => void }) {
  const [items, setItems] = useState(initial);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const es = new EventSource(`/api/activity${runId ? `?runId=${runId}` : ""}`);
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as FeedItem;
      setItems((xs) => [e, ...xs].slice(0, 100));
      onEvent?.(e);
    };
    return () => es.close();
  }, [runId, onEvent]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Activity</h2>
        <span className={cn("flex items-center gap-1.5 text-xs", live ? "text-emerald-500" : "text-[var(--ink-faint)]")}>
          <span className={cn("size-1.5 rounded-full", live ? "bg-emerald-500" : "bg-[var(--ink-faint)]")} />
          {live ? "Live" : "Connecting"}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-[var(--ink-soft)]">Nothing has run yet. Start a run and each step will show up here as it happens.</p>
      ) : (
        <ul className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
          {items.map((it, i) => {
            const Icon = ICON[it.kind];
            return (
              <li key={it.id ?? `${it.node}-${i}`} className="flex items-start gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--surface)]">
                <Icon size={15} className={cn("mt-0.5 shrink-0", it.kind === "error" ? "text-rose-400" : it.kind === "gate" ? "text-pink-400" : "text-[var(--ink-faint)]")} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="font-mono text-xs text-violet-500 dark:text-violet-300">{it.node}</span> <span className="text-[var(--ink)]">{it.message}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-[var(--ink-faint)]">
                  {it.latencyMs ? `${it.latencyMs} ms · ` : ""}
                  {time(it.createdAt)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
