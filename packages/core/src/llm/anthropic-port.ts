import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { LlmPort, StructuredArgs, StructuredResult } from "./port";

type Block = { type: string; id?: string; name?: string; input?: unknown };
type Message = { content: Block[]; usage: { input_tokens: number; output_tokens: number } };
type MessageParam = { role: "user" | "assistant"; content: string | Record<string, unknown>[] };

/** The slice of the Anthropic client this port uses; injectable for tests. */
export type MessagesClient = {
  create(params: {
    model: string;
    max_tokens: number;
    system: string;
    messages: MessageParam[];
    tools: { name: string; description: string; input_schema: Record<string, unknown> }[];
    tool_choice: { type: "tool"; name: string };
  }): Promise<Message>;
};

export class LlmStructuredOutputError extends Error {
  override readonly name = "LlmStructuredOutputError";
  constructor(
    readonly toolName: string,
    readonly lastError: string,
  ) {
    super(`LLM output for ${toolName} failed validation after 3 attempts: ${lastError}`);
  }
}

export const MAX_STRUCTURED_RETRIES = 2;

export type AnthropicPortOptions = {
  client: MessagesClient;
  model: string;
  /** USD per million tokens. Check current pricing at https://docs.claude.com/en/docs/about-claude/pricing. */
  pricePerMTok: { input: number; output: number };
};

function jsonSchemaFor(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _drop, ...rest } = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  return rest;
}

/** Anthropic tool-use with forced tool choice; output Zod-validated, malformed output retried (max 2) with the error fed back. */
export function createAnthropicPort(opts: AnthropicPortOptions): LlmPort {
  return {
    async structured<T>(args: StructuredArgs<T>): Promise<StructuredResult<T>> {
      const tool = { name: args.toolName, description: `Emit the ${args.toolName} result.`, input_schema: jsonSchemaFor(args.schema) };
      const messages: MessageParam[] = [{ role: "user", content: args.user }];
      let inputTokens = 0;
      let outputTokens = 0;
      let lastError = "";

      for (let attempt = 0; attempt <= MAX_STRUCTURED_RETRIES; attempt++) {
        const res = await opts.client.create({
          model: opts.model,
          max_tokens: args.maxTokens ?? 4096,
          system: args.system,
          messages,
          tools: [tool],
          tool_choice: { type: "tool", name: args.toolName },
        });
        inputTokens += res.usage.input_tokens;
        outputTokens += res.usage.output_tokens;
        const block = res.content.find((b) => b.type === "tool_use" && b.name === args.toolName);
        const parsed = args.schema.safeParse(block?.input);
        if (parsed.success) {
          const costUsd = (inputTokens * opts.pricePerMTok.input + outputTokens * opts.pricePerMTok.output) / 1_000_000;
          return { value: parsed.data, inputTokens, outputTokens, costUsd: Math.round(costUsd * 1e6) / 1e6 };
        }
        lastError = block ? parsed.error.message : "no tool_use block in response";
        messages.push(
          { role: "assistant", content: JSON.stringify(block?.input ?? null) },
          { role: "user", content: `Your ${args.toolName} output did not match the schema:\n${lastError}\nCall ${args.toolName} again with corrected input.` },
        );
      }
      throw new LlmStructuredOutputError(args.toolName, lastError);
    },
  };
}

/** Real client from env. */
export function anthropicPortFromEnv(env: NodeJS.ProcessEnv): LlmPort {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required unless VIRALFORGE_FAKE_EXTERNALS=1");
  const sdk = new Anthropic({ apiKey });
  const client: MessagesClient = { create: (params) => sdk.messages.create(params as never) as unknown as Promise<Message> };
  return createAnthropicPort({
    client,
    model: env.LLM_MODEL ?? "claude-sonnet-5-5",
    pricePerMTok: { input: Number(env.LLM_PRICE_INPUT_PER_MTOK ?? 3), output: Number(env.LLM_PRICE_OUTPUT_PER_MTOK ?? 15) },
  });
}
