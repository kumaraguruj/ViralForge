import { anthropicPortFromEnv } from "./anthropic-port";
import { createFakeLlm } from "./fake-port";
import type { LlmPort } from "./port";

export * from "./port";
export * from "./anthropic-port";
export { createFakeLlm } from "./fake-port";

export function createLlmPort(env: NodeJS.ProcessEnv): LlmPort {
  return env.VIRALFORGE_FAKE_EXTERNALS === "1" ? createFakeLlm() : anthropicPortFromEnv(env);
}
