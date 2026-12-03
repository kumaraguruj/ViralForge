import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAnthropicPort, LlmStructuredOutputError, type MessagesClient } from "../anthropic-port";

function clientReturning(...inputs: unknown[]) {
  const create = vi.fn<MessagesClient["create"]>();
  for (const input of inputs) {
    create.mockResolvedValueOnce({
      content: [{ type: "tool_use", id: "t", name: "emit", input }],
      usage: { input_tokens: 1000, output_tokens: 500 },
    });
  }
  return { create };
}

const schema = z.object({ answer: z.number() });
const args = { system: "s", user: "u", schema, toolName: "emit" };

describe("anthropic structured output", () => {
  it("returns parsed tool input with token usage and cost", async () => {
    const client = clientReturning({ answer: 42 });
    const port = createAnthropicPort({ client, model: "claude-sonnet-5-5", pricePerMTok: { input: 3, output: 15 } });
    const res = await port.structured(args);
    expect(res).toEqual({ value: { answer: 42 }, inputTokens: 1000, outputTokens: 500, costUsd: 0.0105 });
    expect(client.create.mock.calls[0]?.[0]).toMatchObject({
      model: "claude-sonnet-5-5",
      tool_choice: { type: "tool", name: "emit" },
    });
  });

  it("retries twice on malformed output then throws", async () => {
    const client = clientReturning({ answer: "x" }, { nope: 1 }, { answer: null });
    const port = createAnthropicPort({ client, model: "m", pricePerMTok: { input: 0, output: 0 } });
    await expect(port.structured(args)).rejects.toBeInstanceOf(LlmStructuredOutputError);
    expect(client.create).toHaveBeenCalledTimes(3);
  });

  it("feeds the validation error back on retry", async () => {
    const client = clientReturning({ answer: "x" }, { answer: 1 });
    const port = createAnthropicPort({ client, model: "m", pricePerMTok: { input: 0, output: 0 } });
    await expect(port.structured(args)).resolves.toMatchObject({ value: { answer: 1 } });
    const retryMessages = JSON.stringify(client.create.mock.calls[1]?.[0].messages);
    expect(retryMessages).toMatch(/did not match the schema/);
  });
});
