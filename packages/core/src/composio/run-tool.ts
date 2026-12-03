import { createHash } from "node:crypto";
import type { z } from "zod";
import type { ComposioPort, PortResult, ProxyRequest, ToolCtx } from "./port";

export type ToolCallLog = {
  slug: string;
  argsHash: string;
  connectedAccountId: string;
  runId: string | null;
  attempt: number;
  latencyMs: number;
  status: "ok" | "error";
  error: string | null;
};

export type RunToolDeps = {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  log?: (entry: ToolCallLog) => Promise<void>;
  baseDelayMs?: number;
  /** Retries for 429/5xx (default 4). Use 0 for non-idempotent writes such as uploads. */
  maxRetries?: number;
};

export class ComposioToolError extends Error {
  override readonly name = "ComposioToolError";
  constructor(
    readonly slug: string,
    readonly status: number,
    readonly retryable: boolean,
    message: string,
  ) {
    super(`${slug}: ${message}`);
  }
}

export const MAX_RETRIES = 4;
const MAX_DELAY_MS = 8000;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const isRetryable = (status: number) => status === 429 || status >= 500;

function hashArgs(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value) ?? "").digest("hex");
}

async function withRetries<T>(
  label: string,
  hashed: unknown,
  ctx: ToolCtx,
  call: () => Promise<PortResult>,
  schema: z.ZodType<T>,
  deps: RunToolDeps,
): Promise<T> {
  if (!ctx.connectedAccountId) {
    throw new ComposioToolError(label, 0, false, "connectedAccountId is required; the default account is never used");
  }
  const sleep = deps.sleep ?? defaultSleep;
  const random = deps.random ?? Math.random;
  const base = deps.baseDelayMs ?? 500;
  const argsHash = hashArgs(hashed);

  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    let result: PortResult;
    try {
      result = await call();
    } catch (err) {
      result = { ok: false, status: 503, message: err instanceof Error ? err.message : String(err) };
    }
    const latencyMs = Math.round(performance.now() - started);
    await deps.log?.({
      slug: label,
      argsHash,
      connectedAccountId: ctx.connectedAccountId,
      runId: ctx.runId ?? null,
      attempt,
      latencyMs,
      status: result.ok ? "ok" : "error",
      error: result.ok ? null : `${result.status} ${result.message}`,
    });

    if (result.ok) {
      const parsed = schema.safeParse(result.data);
      if (!parsed.success) {
        throw new ComposioToolError(label, 200, false, `output did not match schema: ${parsed.error.message}`);
      }
      return parsed.data;
    }
    const retryable = isRetryable(result.status);
    if (!retryable || attempt > (deps.maxRetries ?? MAX_RETRIES)) {
      throw new ComposioToolError(label, result.status, retryable, result.message);
    }
    await sleep(random() * Math.min(MAX_DELAY_MS, base * 2 ** (attempt - 1)));
  }
}

/** Executes a Composio tool with explicit account, retries 429/5xx (max 4, exp backoff + full jitter), validates output. */
export function runTool<T>(
  port: ComposioPort,
  slug: string,
  args: Record<string, unknown>,
  ctx: ToolCtx,
  schema: z.ZodType<T>,
  deps: RunToolDeps = {},
): Promise<T> {
  return withRetries(slug, args, ctx, () => port.execute(slug, args, ctx), schema, deps);
}

/** Same guarantees as runTool for a raw API call through COMPOSIO_PROXY_EXECUTE. */
export function runProxy<T>(
  port: ComposioPort,
  req: ProxyRequest,
  ctx: ToolCtx,
  schema: z.ZodType<T>,
  deps: RunToolDeps = {},
): Promise<T> {
  return withRetries(`PROXY ${req.method} ${req.endpoint}`, req, ctx, () => port.proxy(req, ctx), schema, deps);
}
