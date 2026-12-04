"use client";

import type { RunStatus } from "@viralforge/db";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { StreamEvent } from "@/lib/agents";

type Ctx = { events: StreamEvent[]; status: RunStatus | null; runId: string | null; liveIds: Set<string>; connected: boolean };
const RunEventsContext = createContext<Ctx>({ events: [], status: null, runId: null, liveIds: new Set(), connected: false });

export const useRunEvents = () => useContext(RunEventsContext);

/**
 * One SSE subscription per page. Holds the run's events (oldest first), marks the ones that arrived live
 * (for typewriter effects) and refreshes server data when a step starts or finishes so status stays in sync.
 */
export function RunEventsProvider({ runId, status, initial, children }: { runId: string | null; status: RunStatus | null; initial: StreamEvent[]; children: ReactNode }) {
  const [events, setEvents] = useState(initial);
  const [liveIds] = useState(() => new Set<string>());
  const [connected, setConnected] = useState(false);
  const router = useRouter();
  const lastRefresh = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setEvents(initial), [initial]);

  useEffect(() => {
    const es = new EventSource(`/api/activity${runId ? `?runId=${runId}` : ""}`);
    es.onopen = () => {
      setConnected(true);
      // Anything that happened between the page render and this connection would otherwise be missed.
      lastRefresh.current = Date.now();
      router.refresh();
    };
    es.onerror = () => setConnected(false);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as StreamEvent;
      if (e.id) liveIds.add(e.id);
      setEvents((xs) => (e.id && xs.some((x) => x.id === e.id) ? xs : [...xs, e].slice(-400)));
      if (e.kind === "start" || e.kind === "end" || e.kind === "gate" || e.kind === "error") {
        const wait = Math.max(0, 900 - (Date.now() - lastRefresh.current));
        if (pending.current) clearTimeout(pending.current);
        pending.current = setTimeout(() => {
          lastRefresh.current = Date.now();
          router.refresh();
        }, wait);
      }
    };
    return () => {
      es.close();
      if (pending.current) clearTimeout(pending.current);
    };
  }, [runId, router, liveIds]);

  return <RunEventsContext.Provider value={{ events, status, runId, liveIds, connected }}>{children}</RunEventsContext.Provider>;
}
