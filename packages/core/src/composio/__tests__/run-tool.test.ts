import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ComposioToolError, runProxy, runTool, type ToolCallLog } from "../run-tool";
import { ctx, fakePort } from "./helpers";

const noop = async () => {};

describe("runTool", () => {
  it("retries 429 four times then throws a retryable error", async () => {
    const port = fakePort({ execute: vi.fn(async () => ({ ok: false as const, status: 429, message: "rate" })) });
    await expect(runTool(port, "X", {}, ctx, z.any(), { sleep: noop, random: () => 1 })).rejects.toMatchObject({
      retryable: true,
      status: 429,
    });
    expect(port.execute).toHaveBeenCalledTimes(5);
  });

  it("retries 5xx and returns data once it succeeds", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, message: "down" })
      .mockResolvedValueOnce({ ok: true, data: { n: 1 } });
    const port = fakePort({ execute });
    await expect(runTool(port, "X", {}, ctx, z.object({ n: z.number() }), { sleep: noop })).resolves.toEqual({ n: 1 });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 400", async () => {
    const port = fakePort({ execute: vi.fn(async () => ({ ok: false as const, status: 400, message: "bad" })) });
    await expect(runTool(port, "X", {}, ctx, z.any(), { sleep: noop })).rejects.toBeInstanceOf(ComposioToolError);
    expect(port.execute).toHaveBeenCalledTimes(1);
  });

  it("does not retry a schema mismatch", async () => {
    const port = fakePort({ execute: vi.fn(async () => ({ ok: true as const, data: { n: "x" } })) });
    await expect(runTool(port, "X", {}, ctx, z.object({ n: z.number() }), { sleep: noop })).rejects.toMatchObject({
      retryable: false,
      message: expect.stringMatching(/output did not match schema/),
    });
    expect(port.execute).toHaveBeenCalledTimes(1);
  });

  it("caps exponential backoff at 8000ms", async () => {
    const sleep = vi.fn(async (_ms: number) => {});
    const port = fakePort({ execute: vi.fn(async () => ({ ok: false as const, status: 500, message: "x" })) });
    await runTool(port, "X", {}, ctx, z.any(), { sleep, random: () => 1, baseDelayMs: 3000 }).catch(() => {});
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([3000, 6000, 8000, 8000]);
  });

  it("logs one tool call per attempt with latency and status", async () => {
    const log = vi.fn<(e: ToolCallLog) => Promise<void>>(noop);
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, message: "rate" })
      .mockResolvedValueOnce({ ok: true, data: {} });
    await runTool(fakePort({ execute }), "SLUG", { a: 1 }, { ...ctx, runId: "r1" }, z.any(), { sleep: noop, log });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]?.[0]).toMatchObject({ slug: "SLUG", attempt: 1, status: "error", connectedAccountId: "ca_1", runId: "r1" });
    expect(log.mock.calls[1]?.[0]).toMatchObject({ attempt: 2, status: "ok" });
    expect(typeof log.mock.calls[1]?.[0].latencyMs).toBe("number");
    expect(log.mock.calls[0]?.[0].argsHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("never retries a non-idempotent write when maxRetries is 0", async () => {
    const port = fakePort({ execute: vi.fn(async () => ({ ok: false as const, status: 503, message: "timeout" })) });
    await expect(runTool(port, "UPLOAD", {}, ctx, z.any(), { sleep: noop, maxRetries: 0 })).rejects.toMatchObject({ status: 503 });
    expect(port.execute).toHaveBeenCalledTimes(1);
  });

  it("refuses an empty connectedAccountId", async () => {
    const port = fakePort();
    await expect(runTool(port, "X", {}, { userId: "u", connectedAccountId: "" }, z.any())).rejects.toThrow(/connectedAccountId/);
    expect(port.execute).not.toHaveBeenCalled();
  });
});

describe("runProxy", () => {
  it("passes the request and connected account through and validates output", async () => {
    const proxy = vi.fn(async () => ({ ok: true as const, data: { id: "v1" } }));
    const out = await runProxy(fakePort({ proxy }), { endpoint: "/youtube/v3/videos", method: "PUT", body: { a: 1 } }, ctx, z.object({ id: z.string() }));
    expect(out).toEqual({ id: "v1" });
    expect(proxy).toHaveBeenCalledWith({ endpoint: "/youtube/v3/videos", method: "PUT", body: { a: 1 } }, ctx);
  });
});
