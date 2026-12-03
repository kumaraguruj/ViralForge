import { ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { ActivityFeed, type FeedItem } from "@/components/activity-feed";
import { CandidateList } from "@/components/inbox/candidate-list";
import { GateA } from "@/components/inbox/gate-a";
import { GateB } from "@/components/inbox/gate-b";
import { DisclosureCard } from "@/components/inbox/disclosure-card";
import { RetryButton } from "@/components/inbox/retry-button";
import { canResume } from "@/lib/retry";
import Link from "next/link";
import { RunLive } from "@/components/inbox/run-live";
import { PipelineRail } from "@/components/pipeline-rail";
import { Card } from "@/components/ui/card";
import { db } from "@/server/db";
import { getRunView } from "@/server/run-view";
import { activity } from "@viralforge/db";
import { desc, eq } from "drizzle-orm";

const WORKING: Record<string, string> = {
  scouting: "Scanning YouTube trending for India and screening topics…",
  drafting: "Writing three drafts and scoring them…",
  producing: "Recording the Tamil voiceover and rendering the Short…",
  publishing: "Uploading to YouTube…",
};

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const view = await getRunView(runId);
  if (!view) notFound();
  const { run } = view;
  const feed = await db.select().from(activity).where(eq(activity.runId, runId)).orderBy(desc(activity.createdAt)).limit(30);
  const approved = view.drafts.find((d) => d.draft.id === run.approvedDraftId)?.draft;

  return (
    <div className="space-y-6">
      <RunLive runId={runId} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{view.selected?.title ?? "New run"}</h1>
        {view.selected && (
          <a href={view.selected.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-[var(--ink-soft)] hover:underline">
            Source (inspiration only) <ExternalLink size={13} />
          </a>
        )}
      </div>
      <Card><PipelineRail status={run.status} /></Card>

      {WORKING[run.status] && (
        <Card className="flex items-center gap-3 text-sm text-[var(--ink-soft)]">
          <span className="accent-gradient size-2 animate-pulse rounded-full" />
          {WORKING[run.status]}
        </Card>
      )}

      {run.status === "awaiting_pick" && (
        <Card>
          <h2 className="mb-2 font-semibold">Pick a topic</h2>
          <CandidateList runId={runId} candidates={view.candidates} canPick />
        </Card>
      )}

      {run.status === "awaiting_gate_a" && <GateA runId={runId} drafts={view.drafts} />}

      {run.status === "awaiting_gate_b" && approved && view.video && (
        <Card>
          <h2 className="mb-4 font-semibold">Final check</h2>
          <GateB runId={runId} draft={approved} video={view.video} />
        </Card>
      )}

      {run.status === "done" && view.upload && (
        <Card className="space-y-2">
          <h2 className="font-semibold">Uploaded</h2>
          <p className="text-sm">
            <a href={view.upload.url} target="_blank" rel="noreferrer" className="text-violet-600 hover:underline dark:text-violet-300">{view.upload.url}</a>{" "}
            <span className="text-[var(--ink-soft)]">({view.upload.privacyStatus}{view.upload.publishAt ? `, goes public ${new Date(view.upload.publishAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""})</span>
          </p>
          <p data-testid="upload-video-id" className="font-mono text-xs text-[var(--ink-faint)]">{view.upload.videoId}</p>
          {!view.upload.syntheticFlagSet && (
            <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
              YouTube didn’t accept the AI-content label through the API. In YouTube Studio, open this video and tick “Altered or synthetic content” before it goes public.
            </p>
          )}
          {!view.upload.thumbnailSet && <p className="text-sm text-[var(--ink-soft)]">The custom thumbnail wasn’t set. Phone-verify the channel to allow custom thumbnails.</p>}
        </Card>
      )}

      {run.status === "blocked" && view.upload?.pendingPublic && (
        <Card><DisclosureCard runId={runId} videoUrl={view.upload.url} pending={view.upload.pendingPublic} /></Card>
      )}

      {run.status === "blocked" && !view.upload?.pendingPublic && (
        <Card className="space-y-2">
          <p role="alert" className="text-sm text-rose-500">Blocked: {run.error}</p>
          <p className="text-sm text-[var(--ink-soft)]">
            Fix the publishing account on the <Link href={view.channel ? `/channels/${view.channel.id}` : "/channels"} className="text-violet-600 hover:underline dark:text-violet-300">Channels page</Link>, verify it, then start a new run.
          </p>
        </Card>
      )}

      {canResume(run, new Date()) && (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-rose-500">{run.status === "failed" ? `Stopped at ${run.error}` : "This step has gone quiet; the worker may have restarted."}</p>
          <RetryButton runId={runId} />
        </Card>
      )}

      <Card><ActivityFeed runId={runId} initial={feed.map((f) => ({ ...f, kind: f.kind as FeedItem["kind"] }))} /></Card>
    </div>
  );
}
