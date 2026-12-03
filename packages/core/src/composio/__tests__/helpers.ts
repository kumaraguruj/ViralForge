import { vi } from "vitest";
import type { ComposioPort, PortResult, ToolCtx } from "../port";

export const ctx: ToolCtx = { userId: "u1", connectedAccountId: "ca_1" };

export function fakePort(overrides: Partial<{ [K in keyof ComposioPort]: ComposioPort[K] }> = {}) {
  const port = {
    execute: vi.fn<ComposioPort["execute"]>(async () => ({ ok: true, data: {} }) satisfies PortResult),
    proxy: vi.fn<ComposioPort["proxy"]>(async () => ({ ok: true, data: {} }) satisfies PortResult),
    stageFile: vi.fn<ComposioPort["stageFile"]>(async () => ({ name: "f.mp4", mimetype: "video/mp4", s3key: "k" })),
    getRawTool: vi.fn<ComposioPort["getRawTool"]>(async () => null),
  };
  Object.assign(port, overrides);
  return port;
}
