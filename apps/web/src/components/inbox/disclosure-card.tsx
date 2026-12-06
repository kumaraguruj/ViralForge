"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "../ui/button";
import { useToast } from "../toaster";

export function DisclosureCard({ runId, videoUrl, pending, timezone = "Asia/Kolkata" }: { timezone?: string; runId: string; videoUrl: string; pending: { type: "publishNow" } | { type: "schedule"; publishAtUtc: string } }) {
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const then = pending.type === "publishNow" ? "make it public now" : `schedule it for ${new Date(pending.publishAtUtc).toLocaleString("en-IN", { timeZone: timezone })} (${timezone.replaceAll("_", " ")})`;
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">One step before it goes public</h2>
      <p className="text-sm text-[var(--ink-soft)]">
        The Short is uploaded and <strong>private</strong>. YouTube didn’t accept the AI-content label through the API, so open the video in YouTube Studio,
        go to the details page and tick <em>Altered or synthetic content</em>. Then confirm here and ViralForge will {then}.
      </p>
      <a href={videoUrl} target="_blank" rel="noreferrer" className="text-sm text-brand-fg hover:underline ">{videoUrl}</a>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="size-4 accent-brand" />
        I ticked “Altered or synthetic content” for this video in YouTube Studio
      </label>
      <Button
        variant="primary"
        disabled={!ticked || busy}
        onClick={async () => {
          setBusy(true);
          const res = await fetch(`/api/runs/${runId}/disclosure`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }) });
          setBusy(false);
          const body = (await res.json()) as { error?: string };
          toast(res.ok ? (pending.type === "publishNow" ? "Published" : "Scheduled") : (body.error ?? "Couldn't finish publishing"), res.ok ? "good" : "bad");
          router.refresh();
        }}
      >
        {pending.type === "publishNow" ? "Confirm and publish" : "Confirm and schedule"}
      </Button>
    </div>
  );
}
