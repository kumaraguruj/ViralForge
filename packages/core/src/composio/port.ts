export type ToolCtx = { userId: string; connectedAccountId: string; runId?: string };

export type PortResult = { ok: true; data: unknown } | { ok: false; status: number; message: string };

export type ProxyRequest = {
  endpoint: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  parameters?: { name: string; value: string; in: "query" | "header" }[];
};

export type StagedFile = { name: string; mimetype: string; s3key: string };

export type RawTool = { slug: string; inputParameters: { required?: string[] } };

/** The only surface ViralForge uses to reach Composio. Real and fake implementations satisfy it. */
export interface ComposioPort {
  execute(slug: string, args: Record<string, unknown>, ctx: ToolCtx): Promise<PortResult>;
  proxy(req: ProxyRequest, ctx: ToolCtx): Promise<PortResult>;
  stageFile(localPath: string, toolSlug: string, toolkit: string): Promise<StagedFile>;
  getRawTool(slug: string): Promise<RawTool | null>;
}
