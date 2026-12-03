import { channels, type Db } from "@viralforge/db";
import { readChannelIdentity, type ComposioPort } from "@viralforge/core/composio/index";
import { eq } from "drizzle-orm";

export type VerifyResult =
  | { status: 200; body: { channelId: string; title: string; handle: string } }
  | { status: 400 | 404; body: { error: string } }
  | { status: 409; body: { expected: string; actual: string | null; actualTitle: string | null } };

const norm = (h: string) => h.replace(/^@/, "").toLowerCase();

/**
 * Confirms the connected account really owns this channel. First success pins youtubeChannelId (matched by handle);
 * after that the stored id is the expectation, so a swapped account can't publish to the wrong channel.
 */
export async function verifyChannel(deps: { db: Db; composio: ComposioPort; userId: string }, channelId: string): Promise<VerifyResult> {
  const [channel] = await deps.db.select().from(channels).where(eq(channels.id, channelId));
  if (!channel) return { status: 404, body: { error: "Channel not found" } };
  if (!channel.composioConnectedAccountId) return { status: 400, body: { error: "Add the Composio connected account id first" } };

  const identity = await readChannelIdentity(deps.composio, { userId: deps.userId, connectedAccountId: channel.composioConnectedAccountId });
  const matches = identity && (channel.youtubeChannelId ? identity.channelId === channel.youtubeChannelId : norm(identity.handle) === norm(channel.handle));
  if (!identity || !matches) {
    return { status: 409, body: { expected: channel.youtubeChannelId ?? channel.handle, actual: identity?.channelId ?? null, actualTitle: identity?.title ?? null } };
  }
  if (!channel.youtubeChannelId) await deps.db.update(channels).set({ youtubeChannelId: identity.channelId }).where(eq(channels.id, channel.id));
  return { status: 200, body: identity };
}
