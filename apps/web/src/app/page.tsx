import Link from "next/link";
import { AgentGraph } from "@/components/agents/agent-graph";
import { RunEventsProvider } from "@/components/agents/run-events";
import { RunTimeline } from "@/components/agents/run-timeline";
import { ThoughtStream } from "@/components/agents/thought-stream";
import { CountUp } from "@/components/count-up";
import { StartRunButton } from "@/components/start-run-button";
import { StatusPill } from "@/components/status-pill";
import { Card } from "@/components/ui/card";
import { CalendarClock } from "lucide-react";
import { scheduleSummary } from "@/lib/schedule-summary";
import { dashboardKpis, latestRun, listChannels, recentRuns, runEvents } from "@/server/queries";

const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

export default async function Dashboard() {
  const [kpis, run, [channel], recent] = await Promise.all([dashboardKpis(), latestRun(), listChannels(), recentRuns()]);
  const events = run ? await runEvents(run.id) : [];
  const title = recent.find((r) => r.id === run?.id)?.title;
  const stats: { label: string; value: number; decimals?: number; href?: string; hint?: string; empty?: boolean }[] = [
    { label: "Runs today", value: kpis.runsToday },
    { label: "Waiting for you", value: kpis.awaiting, href: "/inbox" },
    { label: "Published this week", value: kpis.publishedWeek },
    { label: "Avg viral score", value: kpis.avgViralScore ?? 0, decimals: 2, empty: kpis.avgViralScore === null },
    { label: "Uploads left today", value: kpis.quota?.uploads ?? 0, empty: !kpis.quota, ...(kpis.quota ? { hint: `${kpis.quota.units.toLocaleString("en-IN")} API units left` } : {}) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Mission control</h1>
          <p className="mt-1 max-w-2xl text-[var(--ink-soft)]">A Director runs a six-agent crew that turns what {channel ? regionName(channel.regionCode) : "your region"} is watching into {channel?.language === "en" ? "English" : "Tamil"} comedy Shorts{channel ? ` for ${channel.displayName}` : ""}. Every agent works on the Director’s brief and reports back to it, and the run waits for you twice before anything reaches YouTube.</p>
        </div>
        <div className="flex items-center gap-3">
          <kbd className="hidden rounded-md border border-[var(--line)] px-2 py-1 font-mono text-xs text-[var(--ink-faint)] md:inline" title="Command palette">⌘K</kbd>
          {channel && <StartRunButton channelId={channel.id} />}
        </div>
      </div>
      {channel && <ScheduleLine channel={channel} />}

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => {
          const body = (
            <>
              <dt className="text-sm text-[var(--ink-soft)]">{s.label}</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{s.empty ? "—" : <CountUp value={s.value} decimals={s.decimals ?? 0} />}</dd>
              {s.hint && <dd className="mt-1 text-xs text-[var(--ink-faint)]">{s.hint}</dd>}
            </>
          );
          return (
            <Card key={s.label} className="p-4 transition-colors hover:border-brand/30">
              {s.href ? <Link href={s.href} className="block">{body}</Link> : body}
            </Card>
          );
        })}
      </dl>

      <RunEventsProvider runId={run?.id ?? null} status={run?.status ?? null} initial={events}>
        <Card className="overflow-hidden">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-[var(--ink-soft)]">{run ? "Latest run" : "No runs yet"}</p>
              <h2 className="truncate text-lg font-semibold">{title ?? (run ? "Scanning trends…" : "Press “Find trends now” to wake the Scout")}</h2>
            </div>
            {run && (
              <div className="flex items-center gap-3">
                <StatusPill status={run.status} />
                <Link href={`/inbox/${run.id}`} className="text-sm text-brand-fg hover:underline ">Open run</Link>
              </div>
            )}
          </div>
          <AgentGraph />
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2"><ThoughtStream /></Card>
          <div className="space-y-6">
            <Card><RunTimeline /></Card>
            <Card>
              <h2 className="mb-3 font-semibold">Recent runs</h2>
              {recent.length === 0 ? (
                <p className="text-sm text-[var(--ink-soft)]">Runs you start show up here.</p>
              ) : (
                <ul className="space-y-2">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <Link href={`/inbox/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-[var(--surface)]">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm">{r.title ?? "Scanning trends…"}</span>
                          {r.trigger === "schedule" && (
                            <span className="shrink-0 rounded-full border border-[var(--line)] px-1.5 text-[10px] text-[var(--ink-faint)]" title="Started by the channel's schedule">
                              Scheduled
                            </span>
                          )}
                        </span>
                        <StatusPill status={r.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </RunEventsProvider>
    </div>
  );
}

function ScheduleLine({ channel }: { channel: Parameters<typeof scheduleSummary>[0] & { id: string } }) {
  const s = scheduleSummary(channel, new Date());
  return (
    <p className="-mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--ink-soft)]" data-testid="schedule-line">
      <CalendarClock size={15} className={s.state === "on" ? "text-brand-fg" : "text-[var(--ink-faint)]"} />
      {s.state === "on" ? (
        <span>
          Next scheduled run: <span className="font-medium text-[var(--ink)]">{s.next ?? "none in the next two weeks"}</span>
        </span>
      ) : (
        <span>No schedule. Runs start when you press Find trends now.</span>
      )}
      {s.note && <span className="text-turn">{s.note}</span>}
      <Link href={`/channels/${channel.id}#schedule`} className="text-[var(--ink-faint)] underline-offset-2 hover:text-[var(--ink)] hover:underline">
        {s.state === "on" ? "Edit schedule" : "Set a schedule"}
      </Link>
    </p>
  );
}
