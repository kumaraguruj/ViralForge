"use client";

import { ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "./ui/button";
import { useToast } from "./toaster";

export function VerifyButton({ channelId, disabled, verifiedId }: { channelId: string; disabled: boolean; verifiedId: string | null }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();

  const verify = async () => {
    setBusy(true);
    setProblem(null);
    const res = await fetch(`/api/channels/${channelId}/verify`, { method: "POST" });
    const body = (await res.json()) as { title?: string; actualTitle?: string | null; expected?: string; error?: string };
    setBusy(false);
    if (res.ok) {
      toast(`Verified: this account owns ${body.title}`, "good");
      router.refresh();
    } else if (res.status === 409) {
      setProblem(
        body.actualTitle
          ? `This account belongs to “${body.actualTitle}”, not ${body.expected}. Reconnect in Composio and pick the right channel on Google's consent screen.`
          : `This account owns no YouTube channel. Reconnect it in Composio.`,
      );
    } else {
      setProblem(body.error ?? "Verification failed");
    }
  };

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={verify} disabled={disabled || busy}>
          <ShieldCheck size={16} />
          {busy ? "Checking…" : "Verify account"}
        </Button>
        {verifiedId && <span className="font-mono text-xs text-emerald-600 dark:text-emerald-300">{verifiedId}</span>}
      </div>
      {problem && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{problem}</p>}
    </div>
  );
}
