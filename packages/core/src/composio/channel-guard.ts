import { z } from "zod";
import type { ComposioPort, ToolCtx } from "./port";
import { runTool, type RunToolDeps } from "./run-tool";
import { SLUGS } from "./slugs";

export type ChannelIdentity = { channelId: string; title: string; handle: string };

export class ChannelMismatchError extends Error {
  override readonly name = "ChannelMismatchError";
  constructor(
    readonly expected: string,
    readonly actual: string | null,
    readonly actualTitle: string | null,
  ) {
    super(
      actual
        ? `Connected account belongs to "${actualTitle}" (${actual}), not the expected channel ${expected}. Refusing to write.`
        : `Connected account owns no YouTube channel; expected ${expected}. Refusing to write.`,
    );
  }
}

const ChannelsResponse = z.object({
  items: z
    .array(z.object({ id: z.string(), snippet: z.object({ title: z.string(), customUrl: z.string().optional() }) }))
    .default([]),
});

const TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; identity: ChannelIdentity | null }>();

/** Test hook: clears the per-account identity cache. */
export function __resetGuardCache(): void {
  cache.clear();
}

/** The YouTube channel this connected account owns (cached 10 min per account), or null if it owns none. */
export async function readChannelIdentity(
  port: ComposioPort,
  ctx: ToolCtx,
  deps: { now?: () => number } & RunToolDeps = {},
): Promise<ChannelIdentity | null> {
  if (!ctx.connectedAccountId) throw new Error("connectedAccountId is required for the channel identity guard");
  const now = deps.now ?? Date.now;
  const hit = cache.get(ctx.connectedAccountId);
  if (hit && now() - hit.at < TTL_MS) return hit.identity;
  const res = await runTool(port, SLUGS.ytListChannels, { mine: true, part: "snippet" }, ctx, ChannelsResponse, deps);
  const first = res.items[0];
  const identity = first ? { channelId: first.id, title: first.snippet.title, handle: first.snippet.customUrl ?? "" } : null;
  cache.set(ctx.connectedAccountId, { at: now(), identity });
  return identity;
}

/** Throws ChannelMismatchError before any write when the account's channel isn't the expected one. */
export async function assertChannelIdentity(
  port: ComposioPort,
  ctx: ToolCtx,
  expectedChannelId: string,
  deps: { now?: () => number } & RunToolDeps = {},
): Promise<ChannelIdentity> {
  const identity = await readChannelIdentity(port, ctx, deps);
  if (!identity || identity.channelId !== expectedChannelId) {
    throw new ChannelMismatchError(expectedChannelId, identity?.channelId ?? null, identity?.title ?? null);
  }
  return identity;
}
