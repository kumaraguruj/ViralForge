"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useToast } from "../toaster";

/** POSTs a gate decision; optimistic "sent" toast, then refreshes server data. */
export function useResume(runId: string) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const send = useCallback(
    async (decision: Record<string, unknown>, done: string) => {
      setPending(true);
      try {
        const res = await fetch(`/api/runs/${runId}/resume`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(decision) });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast(body.error ?? "That didn't go through", "bad");
          return false;
        }
        toast(done, "good");
        router.refresh();
        return true;
      } finally {
        setPending(false);
      }
    },
    [runId, router, toast],
  );
  return { send, pending };
}
