"use client";

import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "../ui/button";
import { useToast } from "../toaster";

export function RetryButton({ runId }: { runId: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();
  return (
    <Button
      variant="primary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await fetch(`/api/runs/${runId}/retry`, { method: "POST" });
        setBusy(false);
        toast(res.ok ? "Resuming from the last step" : "This run can't be resumed", res.ok ? "good" : "bad");
        router.refresh();
      }}
    >
      <RotateCw size={16} /> Resume
    </Button>
  );
}
