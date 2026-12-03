import type { Client } from "pg";

export type ActivityStreamOptions = {
  connect: () => Promise<Client>;
  runId?: string | null;
  signal: AbortSignal;
  heartbeatMs?: number;
};

/**
 * Server-Sent Events from Postgres LISTEN/NOTIFY. One dedicated connection per subscriber, released on abort.
 * Comments (": …") keep proxies from closing idle streams.
 */
export function createActivityStream(opts: ActivityStreamOptions): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let client: Client | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const cleanup = async () => {
    if (timer) clearInterval(timer);
    timer = null;
    const c = client;
    client = null;
    if (c) await c.end().catch(() => {});
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          void cleanup();
        }
      };
      client = await opts.connect();
      client.on("notification", (msg) => {
        if (!msg.payload) return;
        if (opts.runId) {
          try {
            if ((JSON.parse(msg.payload) as { runId?: string }).runId !== opts.runId) return;
          } catch {
            return;
          }
        }
        send(`data: ${msg.payload}\n\n`);
      });
      await client.query("LISTEN activity");
      send(": connected\n\n");
      timer = setInterval(() => send(": heartbeat\n\n"), opts.heartbeatMs ?? 15_000);
      opts.signal.addEventListener("abort", () => {
        void cleanup().then(() => {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        });
      });
    },
    cancel: cleanup,
  });
}
