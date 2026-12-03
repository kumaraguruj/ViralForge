import pg from "pg";
import { describe, expect, it } from "vitest";
import { createActivityStream } from "../lib/activity-stream";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, match: RegExp, timeoutMs = 5000): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { value, done } = await Promise.race([reader.read(), new Promise<{ value: undefined; done: true }>((r) => setTimeout(() => r({ value: undefined, done: true }), 200))]);
    if (value) text += decoder.decode(value);
    if (match.test(text)) return text;
    if (done && !value) continue;
  }
  return text;
}

describe("activity SSE stream", () => {
  it("streams a NOTIFY payload as an SSE data line, filtered by run", async () => {
    const abort = new AbortController();
    const stream = createActivityStream({ connect: async () => { const c = new pg.Client({ connectionString: DB_URL }); await c.connect(); return c; }, runId: "run-1", signal: abort.signal, heartbeatMs: 50 });
    const reader = stream.getReader();
    await readUntil(reader, /: connected/);

    const sender = new pg.Client({ connectionString: DB_URL });
    await sender.connect();
    await sender.query("SELECT pg_notify('activity', $1)", [JSON.stringify({ runId: "other", message: "skip me" })]);
    await sender.query("SELECT pg_notify('activity', $1)", [JSON.stringify({ runId: "run-1", node: "scout", message: "hello" })]);
    const text = await readUntil(reader, /hello/);
    expect(text).toContain('data: {"runId":"run-1","node":"scout","message":"hello"}\n\n');
    expect(text).not.toContain("skip me");
    expect(await readUntil(reader, /: heartbeat/)).toMatch(/: heartbeat/);
    abort.abort();
    await sender.end();
  });
});
