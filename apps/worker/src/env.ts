import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  DATA_DIR: z.string().min(1),
  APP_URL: z.url(),
  COMPOSIO_USER_ID: z.string().min(1),
  VIRALFORGE_FAKE_EXTERNALS: z.enum(["0", "1"]).default("0"),
  COMPOSIO_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ELEVENLABS_CONNECTED_ACCOUNT_ID: z.string().optional(),
  ELEVENLABS_DEFAULT_VOICE_ID: z.string().optional(),
  YOUTUBE_READ_CONNECTED_ACCOUNT_ID: z.string().optional(),
  S3_BUCKET: z.string().optional(),
});

export type WorkerEnv = z.infer<typeof Env> & { fake: boolean };

/** Validates the worker's environment; with real externals, every key needed for a full run must be present. */
export function parseWorkerEnv(raw: NodeJS.ProcessEnv): WorkerEnv {
  // `KEY=` in a .env file arrives as "": treat it as unset so defaults and required checks apply.
  const cleaned = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const env = Env.parse(cleaned);
  const fake = env.VIRALFORGE_FAKE_EXTERNALS === "1";
  if (!fake) {
    const missing = (["COMPOSIO_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_CONNECTED_ACCOUNT_ID"] as const).filter((k) => !env[k]);
    if (missing.length > 0) throw new Error(`Missing required env: ${missing.join(", ")} (or set VIRALFORGE_FAKE_EXTERNALS=1)`);
  }
  return { ...env, fake };
}
