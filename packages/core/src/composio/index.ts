import { createFakePort, type FakeOptions } from "./fake-port";
import type { ComposioPort } from "./port";
import { createSdkPort } from "./sdk-port";
import snapshotJson from "./snapshot.json" with { type: "json" };

export * from "./port";
export * from "./run-tool";
export * from "./verify-slugs";
export * from "./slugs";
export { createFakePort, type FakeOptions, type FakeProxyHandler } from "./fake-port";

export const SLUG_SNAPSHOT: Readonly<Record<string, readonly string[]>> = snapshotJson;

/** Real SDK port, or the deterministic fake when VIRALFORGE_FAKE_EXTERNALS=1. */
export function createComposioPort(env: NodeJS.ProcessEnv, fake: FakeOptions = {}): ComposioPort {
  if (env.VIRALFORGE_FAKE_EXTERNALS === "1") return createFakePort(fake);
  const key = env.COMPOSIO_API_KEY;
  if (!key) throw new Error("COMPOSIO_API_KEY is required unless VIRALFORGE_FAKE_EXTERNALS=1");
  return createSdkPort(key);
}
export * from "./channel-guard";
