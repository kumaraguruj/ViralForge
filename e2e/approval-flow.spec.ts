import { expect, test } from "@playwright/test";
import pg from "pg";
import { E2E_ENV } from "./env";

const NEW_TITLE = "புது தலைப்பு";

test("trigger run → approve draft 2 with an edit → approve video → mocked upload succeeds", async ({ page }) => {
  // Sign in with the e2e-only provider.
  await page.goto("/signin");
  await page.getByLabel("Test email").fill(E2E_ENV.ALLOWED_EMAIL);
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await expect(page.getByRole("heading", { name: "Mission control" })).toBeVisible();

  // Connect and verify the channel's publishing account (fake Composio says it owns GoViralAI).
  await page.getByRole("link", { name: "Channels" }).first().click();
  await page.getByRole("main").getByRole("link", { name: /GoViralAI/ }).click();
  await page.getByLabel("Composio connected account id").fill("fake-goviralai");
  await page.getByLabel("ElevenLabs voice id").fill("fake-voice");
  await page.getByRole("button", { name: "Save channel" }).click();
  await expect(page.getByText("Channel saved")).toBeVisible();
  await page.getByRole("button", { name: "Verify account" }).click();
  await expect(page.getByText(/Verified: this account owns GoViralAI/)).toBeVisible();

  // Start a run; the worker scans (fake YouTube trending) and waits for a pick.
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.getByRole("button", { name: "Find trends now" }).click();
  await page.waitForURL(/\/inbox\/[0-9a-f-]{36}$/);
  const runUrl = page.url();
  await expect(page.getByRole("heading", { name: "Pick a topic" })).toBeVisible({ timeout: 60_000 });

  // Send the top candidate from the Trends page.
  await page.getByRole("link", { name: "Trends" }).first().click();
  await page.getByRole("button", { name: "Pick this topic", exact: true }).first().click();
  await expect(page.getByText("Topic picked. The Director is briefing the Writer")).toBeVisible();

  // Gate A: three drafts; select 2, edit its title, approve with the keyboard.
  await page.goto(runUrl);
  await expect(page.getByTestId("draft-3")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "test-results/screens/gate-a.png", fullPage: true });
  await page.keyboard.press("2");
  await expect(page.getByTestId("draft-2")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("e");
  const title = page.getByTestId("draft-2").getByLabel("Title");
  await title.fill(NEW_TITLE);
  await page.getByRole("button", { name: "Save edits" }).click();
  await expect(page.getByTestId("draft-2").getByText("Edited")).toBeVisible();
  await page.keyboard.press("a");
  await expect(page.getByText(/Approved\. Recording the voiceover/)).toBeVisible();

  // Gate B: the real Remotion render of the fake voiceover lands in the player.
  const video = page.getByTestId("final-video");
  await expect(video).toBeVisible({ timeout: 240_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  await expect(page.getByLabel("Video title")).toHaveValue(NEW_TITLE);
  await page.screenshot({ path: "test-results/screens/gate-b.png", fullPage: true });
  await page.getByRole("button", { name: "Upload as private" }).click();

  // Done: fake upload id shown, exactly one upload row with the edited title.
  await expect(page.getByRole("heading", { name: "Uploaded" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("upload-video-id")).toHaveText("fakeUpload01");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/screens/done-mobile.png", fullPage: true });

  const client = new pg.Client({ connectionString: E2E_ENV.DATABASE_URL });
  await client.connect();
  const { rows } = await client.query<{ status: string; privacy_status: string; result: { videoId: string } }>("SELECT status, privacy_status, result FROM uploads");
  const { rows: approvals } = await client.query<{ gate: string }>("SELECT gate FROM approvals ORDER BY created_at");
  const { rows: versions } = await client.query<{ reason: string; title: string }>("SELECT reason, content->>'title' AS title FROM draft_versions WHERE reason = 'edit'");
  await client.end();
  expect(rows).toEqual([expect.objectContaining({ status: "uploaded", privacy_status: "private" })]);
  expect(approvals.map((a) => a.gate)).toEqual(["pick", "A", "B"]);
  expect(versions).toEqual([{ reason: "edit", title: NEW_TITLE }]);
});
