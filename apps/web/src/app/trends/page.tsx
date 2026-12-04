import Link from "next/link";
import { CandidateList } from "@/components/inbox/candidate-list";
import { TrendRadar } from "@/components/inbox/trend-radar";
import { Card } from "@/components/ui/card";
import { latestRun } from "@/server/queries";
import { getRunView } from "@/server/run-view";

export default async function Trends() {
  const run = await latestRun();
  const view = run ? await getRunView(run.id) : null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Trends</h1>
        <p className="mt-1 text-[var(--ink-soft)]">
          Safe trending topics from the latest scan, ranked by viral score. Sources are inspiration only; nothing is downloaded or reused.
        </p>
      </div>
      <Card>
        {view ? (
          <>
            {view.run.status !== "awaiting_pick" && (
              <p className="mb-2 text-sm text-[var(--ink-soft)]">
                This run already has a topic. <Link href={`/inbox/${view.run.id}`} className="text-violet-600 hover:underline dark:text-violet-300">Open the run</Link>
              </p>
            )}
            {view.candidates.length > 0 && (
              <div className="mb-6 border-b border-[var(--line)] pb-6">
                <TrendRadar runId={view.run.id} candidates={view.candidates} canPick={view.run.status === "awaiting_pick"} />
              </div>
            )}
            <CandidateList runId={view.run.id} candidates={view.candidates} canPick={view.run.status === "awaiting_pick"} />
          </>
        ) : (
          <p className="py-8 text-center text-sm text-[var(--ink-soft)]">No scans yet. Use “Find trends now” on the dashboard.</p>
        )}
      </Card>
    </div>
  );
}
