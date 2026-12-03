import { Composio } from "@composio/core";
import type { ComposioPort, PortResult, ProxyRequest, RawTool, StagedFile, ToolCtx } from "./port";

const STATUS_IN_MESSAGE = /\b(4\d\d|5\d\d)\b/;

function statusFromError(err: unknown): number {
  if (typeof err === "object" && err !== null) {
    const s = (err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode;
    if (typeof s === "number") return s;
  }
  const match = err instanceof Error ? STATUS_IN_MESSAGE.exec(err.message) : null;
  return match?.[1] ? Number(match[1]) : 503;
}

/** Real Composio port. Server-side only: holds the API key. */
export function createSdkPort(apiKey: string): ComposioPort {
  const composio = new Composio({ apiKey });

  return {
    async execute(slug: string, args: Record<string, unknown>, ctx: ToolCtx): Promise<PortResult> {
      try {
        const res = await composio.tools.execute(slug, {
          userId: ctx.userId,
          connectedAccountId: ctx.connectedAccountId,
          arguments: args,
          dangerouslySkipVersionCheck: true,
        });
        if (res.successful) return { ok: true, data: res.data };
        const msg = res.error ?? "tool reported failure";
        const match = STATUS_IN_MESSAGE.exec(msg);
        return { ok: false, status: match?.[1] ? Number(match[1]) : 422, message: msg };
      } catch (err) {
        return { ok: false, status: statusFromError(err), message: err instanceof Error ? err.message : String(err) };
      }
    },

    async proxy(req: ProxyRequest, ctx: ToolCtx): Promise<PortResult> {
      try {
        const res = (await composio.tools.proxyExecute({
          endpoint: req.endpoint,
          method: req.method,
          ...(req.body === undefined ? {} : { body: req.body }),
          ...(req.parameters ? { parameters: req.parameters } : {}),
          connectedAccountId: ctx.connectedAccountId,
        })) as { status?: number; data?: unknown };
        const status = res.status ?? 200;
        if (status >= 400) return { ok: false, status, message: JSON.stringify(res.data ?? null).slice(0, 500) };
        return { ok: true, data: res.data };
      } catch (err) {
        return { ok: false, status: statusFromError(err), message: err instanceof Error ? err.message : String(err) };
      }
    },

    async stageFile(localPath: string, toolSlug: string, toolkit: string): Promise<StagedFile> {
      const staged = (await composio.files.upload({ file: localPath, toolSlug, toolkitSlug: toolkit })) as StagedFile;
      return { name: staged.name, mimetype: staged.mimetype, s3key: staged.s3key };
    },

    async getRawTool(slug: string): Promise<RawTool | null> {
      try {
        const tool = await composio.tools.getRawComposioToolBySlug(slug);
        const required = (tool.inputParameters as { required?: string[] } | undefined)?.required;
        return { slug: tool.slug, inputParameters: required ? { required } : {} };
      } catch (err) {
        const notFound = err instanceof Error && /not ?found/i.test(`${err.name} ${err.message}`);
        if (notFound || statusFromError(err) === 404) return null;
        throw err;
      }
    },
  };
}
