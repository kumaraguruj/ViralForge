import type { LlmPort, StructuredArgs, StructuredResult } from "./port";

const ANGLES = ["The router has retired", "Escalator is the real tourist spot", "Weather app vs Chennai sky"];

function draft(i: number) {
  return {
    angle: ANGLES[i % ANGLES.length]!,
    hook: ["இது உண்மையா நடந்துச்சு", "யாரும் எதிர்பார்க்கல", "இன்னைக்கு செம சீன்"][i % 3]!,
    script: [
      { voiceLine: "முதல்ல எல்லாரும் சீரியஸா இருந்தாங்க", onScreenText: "சீரியஸ் மோடு", visualPrompt: "calm gradient office" },
      { voiceLine: "அப்புறம் தான் ட்விஸ்ட் வந்துச்சு", onScreenText: "ட்விஸ்ட்!", visualPrompt: "zoom punch", punchline: true },
      { voiceLine: "இப்போ அது தான் ஊரோட பேச்சு", onScreenText: "ஊர் பேச்சு", visualPrompt: "confetti burst", punchline: true },
    ],
    title: ["Nobody saw this coming", "The real tourist attraction", "Weather app had one job"][i % 3]!,
    description: "An original comedic take.",
    hashtags: ["#tamilcomedy", "#shorts"],
    tags: ["tamil comedy", "shorts"],
    thumbnailText: "செம ட்விஸ்ட்",
    riskNotes: [],
  };
}

/** Deterministic LLM stand-in for e2e (VIRALFORGE_FAKE_EXTERNALS=1). Answers by tool name. */
export function createFakeLlm(): LlmPort {
  let single = 0;
  return {
    async structured<T>(args: StructuredArgs<T>): Promise<StructuredResult<T>> {
      const answers: Record<string, unknown> = {
        // Echo the channel's first topic so topic filtering is exercised in fake mode too.
        safety_verdict: { safe: true, flags: [], topics: /Channel topics: ([^,\n]+)/.exec(args.user)?.[1] ? [/Channel topics: ([^,\n]+)/.exec(args.user)![1]!.trim()] : [] },
        write_drafts: { drafts: [draft(0), draft(1), draft(2)] },
        write_draft: draft(single++),
        critique_draft: { hook: 8, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 },
      };
      if (!(args.toolName in answers)) throw new Error(`fake LLM has no answer for ${args.toolName}`);
      return { value: args.schema.parse(answers[args.toolName]), inputTokens: 0, outputTokens: 0, costUsd: 0 };
    },
  };
}
