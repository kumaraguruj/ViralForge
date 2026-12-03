import type { ComposioPort, PortResult, ProxyRequest, RawTool, StagedFile, ToolCtx } from "./port";
import snapshot from "./snapshot.json" with { type: "json" };

/** A fake proxy handler: return a PortResult to answer, or undefined to fall through. */
export type FakeProxyHandler = (req: ProxyRequest, ctx: ToolCtx) => Promise<PortResult | undefined>;

export type FakeOptions = {
  /** YouTube channel returned by YOUTUBE_LIST_CHANNELS per connected account id. */
  channels?: Record<string, { id: string; title: string; handle: string }>;
  proxyHandlers?: FakeProxyHandler[];
};

const FAKE_TRENDING = Array.from({ length: 12 }, (_, i) => ({
  id: `fakevid${String(i).padStart(3, "0")}`,
  snippet: {
    title: [
      "Bengaluru auto driver's 'one minute' explained",
      "Office WiFi gives up during the most important call",
      "Chennai rain vs weather app predictions",
      "Startup announces 'unlimited leave', nobody takes it",
      "Food delivery app sends 'are you okay?' after 3 biryanis",
      "Engineering college reunion: everyone is in sales now",
      "Uncle forwards the same good-morning image 40 times",
      "New metro line opens, everyone films the escalator",
      "Smart fridge firmware update bricks the ice tray",
      "Influencer reviews tap water with 4K B-roll",
      "Wedding photographer drone versus pigeons",
      "Group chat plans a trip that will never happen",
    ][i]!,
    description: "Trending clip description used only as topic inspiration.",
    publishedAt: new Date(Date.UTC(2026, 11, 3, 6 + (i % 4), 0, 0)).toISOString(),
    channelTitle: "Fake Channel",
  },
  statistics: { viewCount: String(500_000 - i * 30_000), likeCount: String(40_000 - i * 2_000), commentCount: String(3_000 - i * 150) },
}));

/** Deterministic Composio stand-in for tests and e2e (VIRALFORGE_FAKE_EXTERNALS=1). Never touches the network. */
export function createFakePort(opts: FakeOptions = {}): ComposioPort {
  const channels = opts.channels ?? { "fake-goviralai": { id: "UCfakeGoViralAI000000000", title: "GoViralAI", handle: "@goviralai" } };
  const uploads = new Map<string, { title: string; privacyStatus: string; publishAt: string | null }>();
  let seq = 0;

  return {
    async execute(slug, args, ctx): Promise<PortResult> {
      switch (slug) {
        case "YOUTUBE_LIST_MOST_POPULAR_VIDEOS":
          return { ok: true, data: { items: FAKE_TRENDING } };
        case "YOUTUBE_LIST_CHANNELS": {
          const ch = channels[ctx.connectedAccountId];
          if (!ch) return { ok: false, status: 404, message: "no channel for account" };
          return { ok: true, data: { items: [{ id: ch.id, snippet: { title: ch.title, customUrl: ch.handle } }] } };
        }
        case "YOUTUBE_MULTIPART_UPLOAD_VIDEO": {
          seq += 1;
          const id = `fakeUpload${String(seq).padStart(2, "0")}`;
          uploads.set(id, { title: String(args.title), privacyStatus: String(args.privacyStatus), publishAt: null });
          return { ok: true, data: { id, snippet: { title: args.title }, status: { privacyStatus: args.privacyStatus } } };
        }
        case "YOUTUBE_UPDATE_VIDEO": {
          const id = String(args.video_id);
          const u = uploads.get(id);
          if (u && typeof args.privacy_status === "string") u.privacyStatus = args.privacy_status;
          return { ok: true, data: { id } };
        }
        case "YOUTUBE_UPDATE_THUMBNAIL":
          return { ok: true, data: { items: [{ default: { url: String(args.thumbnailUrl) } }] } };
        case "YOUTUBE_GET_VIDEO_DETAILS_BATCH": {
          const ids = Array.isArray(args.id) ? args.id.map(String) : [String(args.id)];
          return {
            ok: true,
            data: {
              items: ids.map((id) => {
                const u = uploads.get(id);
                return {
                  id,
                  snippet: { title: u?.title ?? "unknown" },
                  status: { privacyStatus: u?.privacyStatus ?? "private", publishAt: u?.publishAt ?? undefined, uploadStatus: "processed" },
                };
              }),
            },
          };
        }
        default:
          return { ok: false, status: 400, message: `fake port has no handler for ${slug}` };
      }
    },

    async proxy(req, ctx): Promise<PortResult> {
      for (const handler of opts.proxyHandlers ?? []) {
        const res = await handler(req, ctx);
        if (res) return res;
      }
      if (req.endpoint.startsWith("/youtube/v3/videos") && req.method === "PUT") {
        const body = req.body as { id: string; status: { privacyStatus: string; publishAt?: string } };
        const u = uploads.get(body.id);
        if (u) {
          u.privacyStatus = body.status.privacyStatus;
          u.publishAt = body.status.publishAt ?? null;
        }
        return { ok: true, data: { id: body.id, status: body.status } };
      }
      return { ok: false, status: 400, message: `fake port has no proxy handler for ${req.method} ${req.endpoint}` };
    },

    async stageFile(localPath: string): Promise<StagedFile> {
      const name = localPath.split("/").pop() ?? "file";
      return { name, mimetype: name.endsWith(".png") ? "image/png" : "video/mp4", s3key: `fake/${name}` };
    },

    async getRawTool(slug: string): Promise<RawTool | null> {
      const required = (snapshot as Record<string, string[]>)[slug];
      return required ? { slug, inputParameters: { required } } : null;
    },
  };
}
