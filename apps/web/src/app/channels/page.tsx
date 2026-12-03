import { ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Badge, Card } from "@/components/ui/card";
import { listChannels } from "@/server/queries";

export default async function Channels() {
  const rows = await listChannels();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Channels</h1>
        <p className="mt-1 text-[var(--ink-soft)]">Each channel publishes only through its own verified Composio account.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((c) => {
          const verified = !!c.youtubeChannelId && !!c.composioConnectedAccountId;
          return (
            <Link key={c.id} href={`/channels/${c.id}`}>
              <Card className="transition hover:border-violet-400/40">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">{c.displayName}</h2>
                    <p className="text-sm text-[var(--ink-soft)]">{c.handle} · {c.language === "ta" ? "Tamil" : "English"} · {c.regionCode}</p>
                  </div>
                  {verified ? (
                    <Badge tone="good"><ShieldCheck size={13} /> Verified</Badge>
                  ) : (
                    <Badge tone="warn"><ShieldAlert size={13} /> Not verified</Badge>
                  )}
                </div>
                <p className="mt-4 text-sm text-[var(--ink-soft)]">
                  {verified ? "Ready to publish." : c.composioConnectedAccountId ? "Account added. Verify it before publishing." : "Connect the YouTube account in Composio, then paste its connected account id here."}
                </p>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
