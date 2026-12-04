import type { LlmPort, StructuredArgs, StructuredResult } from "../llm/port";

/** The workers shown in the UI. "you" is the human at a gate. */
export type AgentId = "director" | "scout" | "writer" | "critic" | "voice" | "render" | "publisher" | "you";

/** Which agent a Composio tool call belongs to, for the thought stream. */
export function agentForSlug(slug: string): AgentId {
  if (slug === "YOUTUBE_LIST_MOST_POPULAR_VIDEOS") return "scout";
  if (/text-to-speech|ELEVENLABS/i.test(slug)) return "voice";
  return "publisher";
}

export function agentForTool(toolName: string): AgentId {
  if (toolName === "critique_draft") return "critic";
  if (toolName === "safety_verdict") return "scout";
  return "writer";
}

export type LlmCall = { toolName: string; agent: AgentId; inputTokens: number; outputTokens: number; costUsd: number; latencyMs: number };

/** Wraps an LLM port so every call is reported (tokens, cost, latency) to the activity stream. */
export function meteredLlm(inner: LlmPort, onCall: (c: LlmCall) => Promise<void>): LlmPort {
  return {
    async structured<T>(args: StructuredArgs<T>): Promise<StructuredResult<T>> {
      const started = performance.now();
      const res = await inner.structured(args);
      await onCall({
        toolName: args.toolName,
        agent: agentForTool(args.toolName),
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        costUsd: res.costUsd,
        latencyMs: Math.round(performance.now() - started),
      });
      return res;
    },
  };
}
