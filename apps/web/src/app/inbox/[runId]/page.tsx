import { ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { AgentGraph } from "@/components/agents/agent-graph";
import { RunEventsProvider } from "@/components/agents/run-events";
import { RunTimeline } from "@/components/agents/run-timeline";
import { ThoughtStream } from "@/components/agents/thought-stream";
import { StatusPill } from "@/components/status-pill";
import { CandidateList } from "@/components/inbox/candidate-list";
import { TrendRadar } from "@/components/inbox/trend-radar";
import { GateA } from "@/components/inbox/gate-a";
import { GateB } from "@/components/inbox/gate-b";
import { DisclosureCard } from "@/components/inbox/disclosure-card";
import { UploadedCard } from "@/components/inbox/uploaded-card";
import { RetryButton } from "@/components/inbox/retry-button";
import { canResume } from "@/lib/retry";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { runEvents } from "@/server/queries";
import { getRunView } from "@/server/run-view";


export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const view = await getRunView(runId);
  if (!view) notFound();
  const { run } = view;
  const events = await runEvents(runId);
  const approved = view.drafts.find((d) => d.draft.id === run.approvedDraftId)?.draft;

  return (
    <RunEventsProvider runId={runId} status={run.status} initial={events}>
    <div className="space-y-6">
      <div>
        <div className="mb-2"><StatusPill status={run.status} /></div>
        <h1 className="text-2xl font-semibold tracking-tight">{view.selected?.title ?? "New run"}</h1>
        {view.selected && (
          <a href={view.selected.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-[var(--ink-soft)] hover:underline">
            Source (inspiration only) <ExternalLink size={13} />
          </a>
        )}
      </div>
      <Card><AgentGraph reviewLink={false} /></Card>

      {run.status === "awaiting_pick" && (
        <Card>
          <h2 className="mb-4 font-semibold">Pick a topic</h2>
          {view.candidates.length > 0 && (
            <div className="mb-6 border-b border-[var(--line)] pb-6">
              <TrendRadar runId={runId} candidates={view.candidates} canPick />
            </div>
          )}
          <CandidateList runId={runId} candidates={view.candidates} canPick />
        </Card>
      )}

      {run.status === "awaiting_gate_a" && <GateA runId={runId} drafts={view.drafts} />}

      {run.status === "awaiting_gate_b" && approved && view.video && (
        <Card>
          <h2 className="mb-4 font-semibold">Final check</h2>
          <GateB runId={runId} draft={approved} video={view.video} channelHandle={view.channel?.handle ?? "your channel"} timezone={view.channel?.timezone ?? "Asia/Kolkata"} />
        </Card>
      )}

      {run.status === "done" && view.upload && (
        <UploadedCard uploadedAt={view.uploadedAt}>
          <p className="text-sm">
            <a href={view.upload.url} target="_blank" rel="noreferrer" className="text-brand-fg hover:underline ">{view.upload.url}</a>{" "}
            <span className="text-[var(--ink-soft)]">({view.upload.privacyStatus}{view.upload.publishAt ? `, goes public ${new Date(view.upload.publishAt).toLocaleString("en-IN", { timeZone: view.channel?.timezone ?? "Asia/Kolkata" })}` : ""})</span>
          </p>
          <p data-testid="upload-video-id" className="font-mono text-xs text-[var(--ink-faint)]">{view.upload.videoId}</p>
          {!view.upload.syntheticFlagSet && (
            <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
              YouTube didn’t accept the AI-content label through the API. In YouTube Studio, open this video and tick “Altered or synthetic content” before it goes public.
            </p>
          )}
          {!view.upload.thumbnailSet && <p className="text-sm text-[var(--ink-soft)]">The custom thumbnail wasn’t set. Phone-verify the channel to allow custom thumbnails.</p>}
        </UploadedCard>
      )}

      {run.status === "blocked" && view.upload?.pendingPublic && (
        <Card><DisclosureCard timezone={view.channel?.timezone ?? "Asia/Kolkata"} runId={runId} videoUrl={view.upload.url} pending={view.upload.pendingPublic} /></Card>
      )}

      {run.status === "blocked" && !view.upload?.pendingPublic && (
        <Card className="space-y-2">
          <p role="alert" className="text-sm text-rose-500">Blocked: {run.error}</p>
          <p className="text-sm text-[var(--ink-soft)]">
            Fix the publishing account on the <Link href={view.channel ? `/channels/${view.channel.id}` : "/channels"} className="text-brand-fg hover:underline ">Channels page</Link>, verify it, then start a new run.
          </p>
        </Card>
      )}

      {canResume(run, new Date()) && (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-rose-500">{run.status === "failed" ? `Stopped at ${run.error}` : "This step has gone quiet; the worker may have restarted."}</p>
          <RetryButton runId={runId} />
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><ThoughtStream limit={30} /></Card>
        <Card><RunTimeline /></Card>
      </div>
    </div>
    </RunEventsProvider>
  );
}
