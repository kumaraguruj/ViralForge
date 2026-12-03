import { channels } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ChannelForm } from "@/components/channel-form";
import { VerifyButton } from "@/components/verify-button";
import { Card } from "@/components/ui/card";
import { db } from "@/server/db";

export default async function ChannelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [channel] = await db.select().from(channels).where(eq(channels.id, id));
  if (!channel) notFound();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{channel.displayName}</h1>
        <p className="mt-1 text-[var(--ink-soft)]">{channel.handle}</p>
      </div>
      <Card>
        <h2 className="font-semibold">Publishing account</h2>
        <p className="mt-1 text-sm text-[var(--ink-soft)]">
          Verify reads the channel this Composio account owns. Uploads stay blocked until it matches {channel.handle}.
        </p>
        <VerifyButton channelId={channel.id} disabled={!channel.composioConnectedAccountId} verifiedId={channel.youtubeChannelId} />
      </Card>
      <Card>
        <ChannelForm channel={{ ...channel, createdAt: undefined, updatedAt: undefined, deletedAt: undefined }} />
      </Card>
    </div>
  );
}
