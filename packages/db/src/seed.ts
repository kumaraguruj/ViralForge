import { channels } from "./schema";
import type { Db } from "./client";

export const GOVIRALAI_SEED = {
  handle: "@GoViralAI",
  displayName: "GoViralAI",
  language: "ta",
  regionCode: "IN",
  nicheKeywords: [],
  tonePresets: ["sarcastic", "deadpan", "desi-relatable"],
  bannedTopics: ["religion", "communal", "politics", "tragedy", "death", "minors", "medical"],
  allowTanglish: false,
  closingCta: "உங்களுக்கும் இப்படி நடந்திருக்கா? கமெண்ட்ல சொல்லுங்க. {channel}-ஐ சப்ஸ்க்ரைப் பண்ணுங்க!",
  topicsOnly: false,
  autopilot: false,
  composioConnectedAccountId: null,
} as const satisfies Omit<typeof channels.$inferInsert, "id">;

export async function seed(db: Db): Promise<void> {
  await db
    .insert(channels)
    .values({ ...GOVIRALAI_SEED, nicheKeywords: [], tonePresets: [...GOVIRALAI_SEED.tonePresets], bannedTopics: [...GOVIRALAI_SEED.bannedTopics] })
    .onConflictDoNothing({ target: channels.handle });
}
