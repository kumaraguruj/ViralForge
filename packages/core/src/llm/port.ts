import type { z } from "zod";

export type StructuredArgs<T> = {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  toolName: string;
  maxTokens?: number;
};

export type StructuredResult<T> = { value: T; inputTokens: number; outputTokens: number; costUsd: number };

export interface LlmPort {
  structured<T>(args: StructuredArgs<T>): Promise<StructuredResult<T>>;
}
