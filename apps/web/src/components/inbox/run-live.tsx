"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** Refreshes the page's server data when this run emits activity (throttled to once per second). */
export function RunLive({ runId }: { runId: string }) {
  const router = useRouter();
  const last = useRef(0);
  useEffect(() => {
    const es = new EventSource(`/api/activity?runId=${runId}`);
    es.onmessage = () => {
      const now = Date.now();
      if (now - last.current < 1000) return;
      last.current = now;
      router.refresh();
    };
    return () => es.close();
  }, [runId, router]);
  return null;
}
