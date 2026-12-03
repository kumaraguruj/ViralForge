import { z } from "zod";
import type { ComposioPort, RunToolDeps, ToolCtx } from "../../composio";
import { runProxy } from "../../composio";

export type StatusUpdate = { privacyStatus: "private" | "public"; publishAt?: string };

/**
 * videos.update(part=status) through COMPOSIO_PROXY_EXECUTE: the typed Composio tools can't set publishAt,
 * selfDeclaredMadeForKids or containsSyntheticMedia. Returns false instead of throwing so callers can fall back.
 */
export async function setVideoStatus(
  composio: ComposioPort,
  ctx: ToolCtx,
  videoId: string,
  update: StatusUpdate,
  toolDeps?: RunToolDeps,
): Promise<boolean> {
  try {
    await runProxy(
      composio,
      {
        endpoint: "/youtube/v3/videos",
        method: "PUT",
        parameters: [{ name: "part", value: "status", in: "query" }],
        body: {
          id: videoId,
          status: {
            privacyStatus: update.privacyStatus,
            selfDeclaredMadeForKids: false,
            containsSyntheticMedia: true,
            ...(update.publishAt ? { publishAt: update.publishAt } : {}),
          },
        },
      },
      ctx,
      z.unknown(),
      toolDeps,
    );
    return true;
  } catch {
    return false;
  }
}
