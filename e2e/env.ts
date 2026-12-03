export const E2E_PORT = 3100;

/** Everything external is faked; Postgres, Redis, Next.js, BullMQ, LangGraph and Remotion are real. */
export const E2E_ENV = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_e2e",
  REDIS_URL: process.env.E2E_REDIS_URL ?? "redis://localhost:6379/5",
  DATA_DIR: "/tmp/viralforge-e2e",
  APP_URL: `http://localhost:${E2E_PORT}`,
  VIRALFORGE_FAKE_EXTERNALS: "1",
  E2E_AUTH: "1",
  ALLOWED_EMAIL: "e2e@viralforge.test",
  NEXTAUTH_SECRET: "e2e-secret-not-for-production-use-0123456789",
  AUTH_GOOGLE_ID: "e2e",
  AUTH_GOOGLE_SECRET: "e2e",
  COMPOSIO_USER_ID: "e2e-user",
  REMOTION_BROWSER_EXECUTABLE: process.env.REMOTION_BROWSER_EXECUTABLE ?? "/usr/bin/google-chrome",
  REMOTION_CONCURRENCY: "2",
};
