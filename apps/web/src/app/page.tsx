import Link from "next/link";
import { AgentGraph } from "@/components/agents/agent-graph";
import { RunEventsProvider } from "@/components/agents/run-events";
import { RunTimeline } from "@/components/agents/run-timeline";
import { ThoughtStream } from "@/components/agents/thought-stream";
import { CountUp } from "@/components/count-up";
import { StatusPill } from "@/components/status-pill";
import { Card, Section } from "@/components/ui/card";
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
  const strip: { label: string; value: number; decimals?: number; href?: string; empty?: boolean; lead?: boolean }[] = [
    { label: "Waiting for you", value: kpis.awaiting, href: "/inbox", lead: kpis.awaiting > 0 },
    { label: "Runs today", value: kpis.runsToday },
    { label: "Published this week", value: kpis.publishedWeek },
    { label: "Avg viral score", value: kpis.avgViralScore ?? 0, decimals: 2, empty: kpis.avgViralScore === null },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl">
          <h1 className="text-3xl md:text-4xl">Mission control</h1>
          <p className="mt-2 text-[var(--ink-soft)]">
            A Director and six agents turn what {channel ? regionName(channel.regionCode) : "your region"} is watching into {channel?.language === "en" ? "English" : "Tamil"} comedy Shorts
            {channel ? ` for ${channel.displayName}` : ""}. Nothing reaches YouTube without your two approvals.
          </p>
        </div>
        <dl className="flex divide-x divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface)]" data-testid="status-strip">
          {strip.map((s) => {
            const body = (
              <>
                <dt className="whitespace-nowrap text-xs text-[var(--ink-soft)]">{s.label}</dt>
                <dd className={`mt-0.5 font-[family-name:var(--font-display)] text-2xl font-semibold tabular-nums ${s.lead ? "text-turn" : ""}`}>
                  {s.empty ? "—" : <CountUp value={s.value} decimals={s.decimals ?? 0} />}
                </dd>
              </>
            );
            return (
              <div key={s.label} className="px-4 py-2.5">
                {s.href ? (
                  <Link href={s.href} className="block rounded hover:opacity-80">
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </div>
            );
          })}
        </dl>
      </div>

      <RunEventsProvider runId={run?.id ?? null} status={run?.status ?? null} initial={events}>
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            <Card className="overflow-hidden p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-[var(--ink-soft)]">{run ? "Latest run" : "No runs yet"}</p>
                  <h2 className="truncate text-xl">{title ?? (run ? "Scanning trends…" : "Press “Find trends now” to wake the Scout")}</h2>
                </div>
                {run && (
                  <div className="flex items-center gap-3">
                    <StatusPill status={run.status} />
                    <Link href={`/inbox/${run.id}`} className="text-sm text-brand-fg hover:underline">
                      Open run
                    </Link>
                  </div>
                )}
              </div>
              <AgentGraph height={460} />
            </Card>
            <div className="border-t border-[var(--line)] pt-5">
              <ThoughtStream />
            </div>
          </div>

          <aside className="min-w-0 space-y-6">
            <div className="border-t border-[var(--line)] pt-5 xl:border-t-0 xl:pt-0">
              <RunTimeline />
            </div>
            <Section title="Recent runs">
              {recent.length === 0 ? (
                <p className="text-sm text-[var(--ink-soft)]">Runs you start show up here.</p>
              ) : (
                <ul className="-mx-2 space-y-0.5">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <Link href={`/inbox/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-[var(--surface)]">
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
            </Section>
          </aside>
        </div>
      </RunEventsProvider>
    </div>
  );
}
