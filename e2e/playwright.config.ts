import { defineConfig } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "./env";

const env = { ...process.env, ...E2E_ENV } as Record<string, string>;

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts/,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  globalSetup: "./global-setup.ts",
  use: {
    baseURL: E2E_ENV.APP_URL,
    trace: "retain-on-failure",
    ...(process.env.PW_CHROME ? { launchOptions: { executablePath: process.env.PW_CHROME } } : {}),
  },
  webServer: [
    {
      command: `pnpm --filter @viralforge/web exec next dev --port ${E2E_PORT}`,
      url: `${E2E_ENV.APP_URL}/signin`,
      env,
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --filter @viralforge/worker exec tsx src/index.ts",
      env,
      wait: { stdout: /worker ready/ },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
