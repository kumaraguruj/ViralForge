import Link from "next/link";
import { ActivityFeed, type FeedItem } from "@/components/activity-feed";
import { PipelineRail } from "@/components/pipeline-rail";
import { StartRunButton } from "@/components/start-run-button";
import { Card } from "@/components/ui/card";
import { dashboardKpis, latestRun, listChannels, recentActivity } from "@/server/queries";

export default async function Dashboard() {
  const [kpis, run, feed, [channel]] = await Promise.all([dashboardKpis(), latestRun(), recentActivity(), listChannels()]);
  const stats = [
    { label: "Runs today", value: kpis.runsToday },
    { label: "Waiting for you", value: kpis.awaiting, href: "/inbox" },
    { label: "Published this week", value: kpis.publishedWeek },
    { label: "Avg viral score", value: kpis.avgViralScore === null ? "—" : kpis.avgViralScore.toFixed(2) },
    { label: "Uploads left today", value: kpis.quota ? `${kpis.quota.uploads}` : "—", hint: kpis.quota ? `${kpis.quota.units.toLocaleString("en-IN")} API units` : undefined },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Studio</h1>
          <p className="mt-1 text-[var(--ink-soft)]">Trending topics in, Tamil comedy Shorts out. Nothing publishes without your two approvals.</p>
        </div>
        {channel && <StartRunButton channelId={channel.id} />}
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => {
          const body = (
            <>
              <dt className="text-sm text-[var(--ink-soft)]">{s.label}</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{s.value}</dd>
              {s.hint && <dd className="mt-1 text-xs text-[var(--ink-faint)]">{s.hint}</dd>}
            </>
          );
          return (
            <Card key={s.label} className="p-4">
              {s.href ? <Link href={s.href} className="block">{body}</Link> : body}
            </Card>
          );
        })}
      </dl>

      <Card>
        <div className="mb-6 flex items-center justify-between">
          <h2 className="font-semibold">Latest run</h2>
          {run && (
            <Link href={`/inbox/${run.id}`} className="text-sm text-violet-600 hover:underline dark:text-violet-300">
              Open run
            </Link>
          )}
        </div>
        {run ? <PipelineRail status={run.status} /> : <p className="text-sm text-[var(--ink-soft)]">No runs yet. “Find trends now” scans YouTube India and brings the best topics to you.</p>}
        {run?.status === "failed" && <p className="mt-4 text-sm text-rose-500">This run stopped: {run.error}. Open it to resume from the last step.</p>}
      </Card>

      <Card>
        <ActivityFeed initial={feed.map((f) => ({ ...f, kind: f.kind as FeedItem["kind"] }))} />
      </Card>
    </div>
  );
}
