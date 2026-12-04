import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { LlmPort } from "../../llm";
import { agentForSlug, agentForTool, meteredLlm } from "../agents";

describe("agentForSlug", () => {
  it("maps Composio tools to the agent that uses them", () => {
    expect(agentForSlug("YOUTUBE_LIST_MOST_POPULAR_VIDEOS")).toBe("scout");
    expect(agentForSlug("PROXY POST /v1/text-to-speech/v1/with-timestamps")).toBe("voice");
    expect(agentForSlug("YOUTUBE_MULTIPART_UPLOAD_VIDEO")).toBe("publisher");
    expect(agentForSlug("PROXY PUT /youtube/v3/videos")).toBe("publisher");
    expect(agentForSlug("YOUTUBE_LIST_CHANNELS")).toBe("publisher");
  });
});

describe("agentForTool", () => {
  it("maps LLM tool names to writer, critic or scout", () => {
    expect(agentForTool("write_drafts")).toBe("writer");
    expect(agentForTool("write_draft")).toBe("writer");
    expect(agentForTool("critique_draft")).toBe("critic");
    expect(agentForTool("safety_verdict")).toBe("scout");
  });
});

describe("meteredLlm", () => {
  it("reports each call's tool, tokens, cost and latency, and passes the value through", async () => {
    const inner: LlmPort = { structured: vi.fn(async () => ({ value: { ok: 1 }, inputTokens: 120, outputTokens: 40, costUsd: 0.0012 })) as LlmPort["structured"] };
    const onCall = vi.fn(async () => {});
    const llm = meteredLlm(inner, onCall);
    const res = await llm.structured({ system: "s", user: "u", schema: z.object({ ok: z.number() }), toolName: "critique_draft" });
    expect(res.value).toEqual({ ok: 1 });
    expect(onCall).toHaveBeenCalledWith(expect.objectContaining({ toolName: "critique_draft", agent: "critic", inputTokens: 120, outputTokens: 40, costUsd: 0.0012, latencyMs: expect.any(Number) }));
  });
});
