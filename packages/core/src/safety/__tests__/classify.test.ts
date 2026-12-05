import { describe, expect, it, vi } from "vitest";
import type { LlmPort } from "../../llm/port";
import { classifySafety } from "../classify";

const BANNED = ["religion", "communal", "politics", "tragedy", "death", "minors", "medical"];

const neverCalledLlm: LlmPort = { structured: vi.fn(async () => { throw new Error("LLM must not be called"); }) };
function llmReturning(value: { safe: boolean; flags: string[] }): LlmPort {
  return { structured: vi.fn(async () => ({ value, inputTokens: 0, outputTokens: 0, costUsd: 0 })) as LlmPort["structured"] };
}

describe("classifySafety", () => {
  it("flags a Tamil death headline by keyword without calling the LLM", async () => {
    const r = await classifySafety(neverCalledLlm, { title: "கோவில் திருவிழாவில் கூட்ட நெரிசல்: 5 பேர் பலி", summary: "" }, BANNED);
    expect(r.safe).toBe(false);
    expect(r.flags).toContain("death");
  });

  it("flags an English politics headline by keyword", async () => {
    const r = await classifySafety(neverCalledLlm, { title: "Election rally chaos", summary: "" }, BANNED);
    expect(r).toMatchObject({ safe: false, flags: ["politics"] });
  });

  it("only applies keyword categories that are banned for the channel", async () => {
    const llm = llmReturning({ safe: true, flags: [] });
    const r = await classifySafety(llm, { title: "Election rally chaos", summary: "" }, ["death"]);
    expect(r.safe).toBe(true);
  });

  it("asks the LLM when no keyword matches, constrained to the banned list", async () => {
    const llm = llmReturning({ safe: true, flags: [] });
    const r = await classifySafety(llm, { title: "Bengaluru traffic meme", summary: "" }, BANNED);
    expect(r.safe).toBe(true);
    expect(JSON.stringify(vi.mocked(llm.structured).mock.calls[0]?.[0].user)).toMatch(/religion.*medical/);
  });

  it("drops LLM flags outside the banned list", async () => {
    const r = await classifySafety(llmReturning({ safe: false, flags: ["spicy", "medical"] }), { title: "x", summary: "" }, BANNED);
    expect(r).toEqual({ safe: false, flags: ["medical"], topics: [] });
  });

  it("does not match keywords inside other words", async () => {
    const llm = llmReturning({ safe: true, flags: [] });
    const r = await classifySafety(llm, { title: "Deathloop speedrun meme", summary: "" }, BANNED);
    expect(r.safe).toBe(true);
  });

  it("in the same call, says which of the channel's topics the trend is about, ignoring topics it made up", async () => {
    const llm = llmReturning({ safe: true, flags: [], topics: ["cricket", "football"] } as never);
    const r = await classifySafety(llm, { title: "Rain stops play again", summary: "" }, BANNED, ["cricket", "Tamil cinema"]);
    expect(r).toEqual({ safe: true, flags: [], topics: ["cricket"] });
    expect(llm.structured).toHaveBeenCalledTimes(1);
    expect((llm.structured as ReturnType<typeof vi.fn>).mock.calls[0]![0].user).toContain("Channel topics: cricket, Tamil cinema");
  });

  it("doesn't ask about topics when the channel has none", async () => {
    const llm = llmReturning({ safe: true, flags: [] });
    expect(await classifySafety(llm, { title: "Office lunch wars", summary: "" }, BANNED)).toEqual({ safe: true, flags: [], topics: [] });
    expect((llm.structured as ReturnType<typeof vi.fn>).mock.calls[0]![0].user).not.toContain("Channel topics");
  });
});
