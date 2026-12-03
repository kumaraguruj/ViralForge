import Link from "next/link";
import { Badge, Card } from "@/components/ui/card";
import { inboxRuns } from "@/server/run-view";

const LABEL: Record<string, { text: string; tone: "accent" | "neutral" | "good" | "bad" | "warn" }> = {
  awaiting_pick: { text: "Pick a topic", tone: "accent" },
  awaiting_gate_a: { text: "Approve a script", tone: "accent" },
  awaiting_gate_b: { text: "Approve the video", tone: "accent" },
  done: { text: "Uploaded", tone: "good" },
  failed: { text: "Stopped", tone: "bad" },
  rejected: { text: "Rejected", tone: "neutral" },
  blocked: { text: "Blocked", tone: "bad" },
};

export default async function InboxPage() {
  const rows = await inboxRuns();
  const waiting = rows.filter((r) => r.status.startsWith("awaiting"));
  const rest = rows.filter((r) => !r.status.startsWith("awaiting"));
  const List = ({ items }: { items: typeof rows }) => (
    <ul className="divide-y divide-[var(--line)]">
      {items.map((r) => {
        const l = LABEL[r.status] ?? { text: r.status.replaceAll("_", " "), tone: "neutral" as const };
        return (
          <li key={r.id}>
            <Link href={`/inbox/${r.id}`} className="flex items-center justify-between gap-4 py-3 hover:opacity-80">
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.title ?? "Scanning trends…"}</span>
                <span className="text-xs text-[var(--ink-faint)]">{r.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</span>
              </span>
              <Badge tone={l.tone}>{l.text}</Badge>
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
      <Card>
        <h2 className="mb-2 font-semibold">Waiting for you</h2>
        {waiting.length ? <List items={waiting} /> : <p className="py-6 text-sm text-[var(--ink-soft)]">Nothing to approve. New runs land here when they need you.</p>}
      </Card>
      {rest.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Recent runs</h2>
          <List items={rest} />
        </Card>
      )}
    </div>
  );
}
