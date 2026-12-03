# ViralForge Slice 1 — Trend → Private Upload — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One durable, human-gated path from YouTube trending (region IN) to a **private** Tamil comedy Short on @GoViralAI, with a dashboard to drive it.

**Architecture:** pnpm/Turborepo monorepo. `packages/core` holds Composio + LLM ports, Zod schemas, scoring, agents and the LangGraph graph (Postgres checkpointer, two `interrupt()` gates). `apps/worker` runs the graph and render/upload jobs on BullMQ; `apps/web` (Next.js 15) reads Postgres, resumes gates by enqueueing commands, and streams activity over SSE fed by `pg_notify`.

**Tech Stack:** Node 22, pnpm 9, Turborepo, TypeScript strict, Next.js 15 + React 19, Tailwind v4 + shadcn/ui + Framer Motion + lucide-react, LangGraph.js + `@langchain/langgraph-checkpoint-postgres`, `@anthropic-ai/sdk`, `@composio/core`, Drizzle + Postgres 16, BullMQ + Redis 7, Remotion + ffmpeg, MinIO (`@aws-sdk/client-s3` + presigner), Zod, Vitest, Playwright, pino, NextAuth v5.

**Spec:** `docs/superpowers/specs/2026-12-03-viralforge-design.md` (plus the source build prompt it references). Read both.

**Out of this slice (Plan 2+):** Reddit/Parallel sources, embedding clustering + fact-check, Trend Radar card view/sparklines, Studio page, Published library, Settings page, cost caps, notifications, ⌘K palette, pipeline visualiser animation, draft diff view, BullMQ scan cron, autopilot.

## Global Constraints

- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`. No `any` outside generated files. No `TODO`, no stubs.
- Every Composio call passes an explicit `connectedAccountId`; never rely on the default account.
- Every YouTube **write** is preceded by `assertChannelIdentity` (Task 5).
- Uploads always use `privacyStatus: "private"`; going public happens only via the status update in Task 13 after a Gate B decision.
- Never download or re-upload third-party video/audio. Source items are text/metadata only.
- Description always contains the source attribution URL.
- `LLM_MODEL` default `claude-sonnet-5-5`.
- Channel seed: `@GoViralAI`, `language: "ta"`, `regionCode: "IN"`, tones `["sarcastic","deadpan","desi-relatable"]`, banned `["religion","communal","politics","tragedy","death","minors","medical"]`, `autopilot: false`, `allowTanglish: false`, `composioConnectedAccountId: null`.
- Hook ≤ 8 words; title ≤ 60 chars; final MP4 ≤ 60 s, H.264, 1080×1920 @ 30 fps; thumbnail 1280×720 PNG.
- Times stored UTC; UI displays Asia/Kolkata.
- External calls go through `ComposioPort` / `LlmPort`; `VIRALFORGE_FAKE_EXTERNALS=1` swaps in deterministic fakes (used by e2e).
- `.env.example`: `COMPOSIO_API_KEY, COMPOSIO_USER_ID, ANTHROPIC_API_KEY, LLM_MODEL, DATABASE_URL, REDIS_URL, NEXTAUTH_SECRET, ALLOWED_EMAIL, APP_URL, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, DATA_DIR, ELEVENLABS_CONNECTED_ACCOUNT_ID, VIRALFORGE_FAKE_EXTERNALS`.
- After each task: `pnpm typecheck && pnpm test` green before commit. Commit trailer per session attribution.

## Review Focus

1. **Voiceover longer than 60 s** (Tamil runs long) → Producer must not render; route back to Creator with feedback "trim to ≤ 55 s". Test in Task 11.
2. **Worker crash mid-run** → resuming the same `runId` must not re-render an existing `renderHash` or re-upload an existing idempotency key. Tests in Tasks 12 and 14.
3. **Composio staged file expired (404)** → re-stage once, then fail clearly. Test in Task 13.
4. **Schedule time in the past or < 15 min ahead** → Gate B decision rejected with a field error before reaching YouTube. Test in Task 3.
5. **Tamil captions with combining marks / emoji** → chunks never split a grapheme cluster. Test in Task 9.

---

### Task 1: Monorepo scaffold + local infra

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `vitest.workspace.ts`, `.env.example`, `.gitignore`, `.nvmrc` (`22`), `docker-compose.yml`
- Create: `packages/{core,db,video}/package.json` + `tsconfig.json`, `apps/{web,worker}/package.json` + `tsconfig.json`
- Test: `packages/core/src/__tests__/smoke.test.ts`

**Interfaces:**
- Produces: root scripts `dev`, `build`, `typecheck`, `test`, `test:e2e`, `db:migrate`, `db:seed`; workspace names `@viralforge/{core,db,video,web,worker}`.

- [ ] **Step 1:** Write `smoke.test.ts`: `expect(1 + 1).toBe(2)` (proves Vitest wiring).
- [ ] **Step 2:** Write workspace/turbo/tsconfig files per Global Constraints. `docker-compose.yml`: `postgres:16` (5432, db `viralforge`), `redis:7` (6379), `minio/minio` (9000/9001) + `minio/mc` init container creating bucket `viralforge`.
- [ ] **Step 3:** Run `pnpm install && pnpm typecheck && pnpm test` → all PASS. Run `docker compose up -d && docker compose ps` → 3 services healthy.
- [ ] **Step 4:** Commit `chore: scaffold monorepo and local infra`.

### Task 2: Database schema, migrations, seed

**Files:**
- Create: `packages/db/src/schema.ts`, `packages/db/src/client.ts`, `packages/db/drizzle.config.ts`, `packages/db/src/seed.ts`, `packages/db/migrations/*` (generated)
- Test: `packages/db/src/__tests__/schema.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle instance), `createDb(url: string)`, `type ChannelRow = typeof channels.$inferSelect`, table objects `channels, runs, trendCandidates, drafts, draftVersions, approvals, renderJobs, assets, uploads, toolCalls, quotaUsage, settings`; enums `runStatus = "scouting"|"drafting"|"awaiting_gate_a"|"producing"|"awaiting_gate_b"|"publishing"|"done"|"failed"|"blocked"|"rejected"`.

Column decisions the implementer can't infer:
- `channels`: `id uuid pk`, `handle text unique`, `youtubeChannelId text null`, `composioConnectedAccountId text null`, `language text` (`ta|en`), `regionCode text`, `nicheKeywords text[]`, `tonePresets text[]`, `bannedTopics text[]`, `voiceId text null`, `allowTanglish bool`, `autopilot bool`, `deletedAt timestamptz null`.
- `uploads.idempotencyKey text unique not null`.
- `renderJobs.renderHash text unique not null`.
- `toolCalls`: `slug, argsHash, connectedAccountId, latencyMs int, costUsd numeric(10,6), status ("ok"|"error"), error text null, runId uuid null`.
- `quotaUsage`: unique `(channelId, quotaDay date)`, `unitsUsed int`.
- All tables: `createdAt`, `updatedAt` default `now()`; FKs `on delete cascade` from run-owned tables to `runs`; index `runs(channelId, createdAt desc)`, `trendCandidates(runId, viralScore desc)`.

- [ ] **Step 1: Write failing tests** (against `DATABASE_URL` test DB, truncated per test):
```ts
it("seed creates @GoViralAI once", async () => {
  await seed(db); await seed(db);
  const rows = await db.select().from(channels).where(eq(channels.handle, "@GoViralAI"));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ language: "ta", regionCode: "IN", autopilot: false, composioConnectedAccountId: null });
});
it("rejects duplicate upload idempotency key", async () => {
  await insertUpload(db, { idempotencyKey: "k1" });
  await expect(insertUpload(db, { idempotencyKey: "k1" })).rejects.toThrow(/unique/i);
});
```
- [ ] **Step 2:** Run `pnpm --filter @viralforge/db test` → FAIL (no schema).
- [ ] **Step 3:** Implement schema, `pnpm db:generate`, `seed(db): Promise<void>` (upsert on `handle`).
- [ ] **Step 4:** Run `pnpm db:migrate && pnpm --filter @viralforge/db test` → PASS.
- [ ] **Step 5:** Commit `feat(db): schema, migrations, GoViralAI seed`.

### Task 3: Domain schemas (Zod)

**Files:**
- Create: `packages/core/src/schemas/{trend.ts,draft.ts,decisions.ts,state.ts,index.ts}`
- Test: `packages/core/src/schemas/__tests__/schemas.test.ts`

**Interfaces:**
- Produces: `TrendCandidate`, `Beat`, `ContentDraft`, `DraftScores`, `GateADecision`, `GateBDecision`, `GraphState` (Zod schemas + inferred types, same names).
  - `TrendCandidate` and `ContentDraft` fields exactly as the source spec; `factCheck.status: "verified"|"unverified"|"unchecked"`; `ContentDraft.scores: { hook, jokeDensity, clarity, originality, policyRisk }` each 0–10.
  - `GateADecision = {type:"approve", draftId, edits?: Partial<Pick<ContentDraft,"hook"|"script"|"title"|"description"|"tags"|"hashtags"|"thumbnailText">>} | {type:"rewrite", draftId, feedback} | {type:"regenerateAll"} | {type:"reject", reason?}`
  - `GateBDecision = {type:"publishNow"|"private", meta, syntheticDisclosureConfirmed?: boolean} | {type:"schedule", publishAtUtc: string, meta, syntheticDisclosureConfirmed?: boolean} | {type:"sendBack", feedback: string}` where `meta = {title: string (≤ 100), description: string, tags: string[]}`.
  - `GraphState` = source-spec state + `rewriteTarget: string | null`, `renderHash: string | null`.
  - `parseGateBDecision(input: unknown, now: Date): GateBDecision` — applies the schedule refine.

- [ ] **Step 1: Write failing tests:**
```ts
expect(ContentDraft.safeParse({ ...validDraft, hook: "ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது" }).success).toBe(false); // 9 words
expect(ContentDraft.safeParse({ ...validDraft, title: "x".repeat(61) }).success).toBe(false);
const now = new Date("2026-12-03T10:00:00Z");
expect(() => parseGateBDecision({ type: "schedule", publishAtUtc: "2026-12-03T10:10:00Z", meta }, now)).toThrow(/at least 15 minutes/);
expect(parseGateBDecision({ type: "schedule", publishAtUtc: "2026-12-03T10:16:00Z", meta }, now).type).toBe("schedule");
expect(GateADecision.safeParse({ type: "rewrite", draftId: "d1" }).success).toBe(false); // feedback required
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (word count via whitespace split after trim). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): domain schemas`.

### Task 4: Composio port, `runTool`, `runProxy`, slug verification

**Files:**
- Create: `packages/core/src/composio/{port.ts,sdk-port.ts,fake-port.ts,run-tool.ts,verify-slugs.ts,slugs.ts,snapshot.json}`
- Test: `packages/core/src/composio/__tests__/{run-tool.test.ts,verify-slugs.test.ts}`

**Interfaces:**
- Produces:
  - `type ToolCtx = { userId: string; connectedAccountId: string; runId?: string }`
  - `type PortResult = { ok: true; data: unknown } | { ok: false; status: number; message: string }`
  - `interface ComposioPort { execute(slug: string, args: Record<string, unknown>, ctx: ToolCtx): Promise<PortResult>; proxy(req: { endpoint: string; method: "GET"|"POST"|"PUT"|"PATCH"; body?: unknown; parameters?: {name:string;value:string;in:"query"|"header"}[] }, ctx: ToolCtx): Promise<PortResult>; stageFile(localPath: string, toolSlug: string, toolkit: string): Promise<{ name: string; mimetype: string; s3key: string }>; getRawTool(slug: string): Promise<{ slug: string; inputParameters: { required?: string[] } } | null> }`
  - `runTool<T>(port, slug, args, ctx, schema: z.ZodType<T>, deps?: { sleep?, random?, log? }): Promise<T>`; `runProxy<T>(…same with request…)`
  - `class ComposioToolError extends Error { slug; status; retryable }`
  - `verifySlugs(port, slugs: readonly string[], snapshot): Promise<void>` throws `SlugVerificationError` listing every missing slug and every changed `required[]`.
  - `SLUGS` const: the YouTube + ElevenLabs slugs this slice calls (Reddit/Parallel slugs join in Plan 2).
  - `createComposioPort(env): ComposioPort` — returns fake when `VIRALFORGE_FAKE_EXTERNALS=1`.
- Retry rule: retry when `status === 429 || status >= 500`; delay = `random() * min(8000, 500 * 2 ** attempt)`; max 4 retries. Zod failure is not retried. Each attempt writes a `toolCalls` row via `deps.log`.

- [ ] **Step 1: Write failing tests:**
```ts
it("retries 429 four times then throws retryable error", async () => {
  const port = fakePort({ execute: always({ ok: false, status: 429, message: "rate" }) });
  await expect(runTool(port, "X", {}, ctx, z.any(), { sleep: noop, random: () => 1 })).rejects.toMatchObject({ retryable: true });
  expect(port.execute).toHaveBeenCalledTimes(5);
});
it("does not retry 400", async () => { /* calledTimes(1) */ });
it("does not retry schema mismatch and throws ZodError-wrapped ComposioToolError", async () => { /* calledTimes(1) */ });
it("uses exponential cap 8000ms", async () => { /* sleep args with random=()=>1: [500,1000,2000,4000] */ });
it("logs one toolCalls row per attempt with latency and status", async () => { /* log spy */ });
it("verifySlugs reports missing slug and changed required fields together", async () => {
  await expect(verifySlugs(port, ["A","B"], { A: ["x"], B: ["y"] })).rejects.toThrow(/B: missing[\s\S]*A: required changed/);
});
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. `sdk-port.ts` wraps `@composio/core` (`tools.execute`, `tools.proxyExecute`, file upload helper, `tools.getRawComposioToolBySlug`) — confirm method names against the installed SDK version's types before writing. `snapshot.json` = required fields observed 2026-12-03 (design doc C1/C3/C4/C5).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): composio port with retries, logging, slug verification`.

### Task 5: Channel identity guard

**Files:**
- Create: `packages/core/src/composio/channel-guard.ts`
- Test: `packages/core/src/composio/__tests__/channel-guard.test.ts`

**Interfaces:**
- Consumes: `runTool`, `ComposioPort`.
- Produces: `assertChannelIdentity(port, ctx: ToolCtx, expectedChannelId: string, deps?: { now?: () => number }): Promise<{ channelId: string; title: string; handle: string }>`; `class ChannelMismatchError extends Error { expected; actual; actualTitle }`. Uses `YOUTUBE_LIST_CHANNELS { mine: true, part: "snippet" }`; caches per `connectedAccountId` for 10 min (module-level Map, exported `__resetGuardCache` for tests).

- [ ] **Step 1: Write failing tests:**
```ts
it("throws ChannelMismatchError naming the actual channel", async () => {
  const port = fakeChannels({ id: "UCaCD9CahXqjQPiRx8ITmHOg", title: "Swamy Saranam" });
  await expect(assertChannelIdentity(port, ctx, "UCgoviral")).rejects.toMatchObject({ actualTitle: "Swamy Saranam" });
});
it("caches for 10 minutes", async () => { /* 2 calls at t and t+9min → 1 execute; t+11min → 2 */ });
it("refuses when connectedAccountId is empty", async () => { /* throws before calling port */ });
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): channel identity guard`.

### Task 6: Viral scoring

**Files:**
- Create: `packages/core/src/scoring/{viral-score.ts,weights.ts}`
- Test: `packages/core/src/scoring/__tests__/viral-score.test.ts`

**Interfaces:**
- Produces: `type ScoringWeights = { velocity: number; engagement: number; crossSourceBoost: number; halfLifeHours: number }`; `DEFAULT_WEIGHTS = { velocity: 1, engagement: 1, crossSourceBoost: 0.5, halfLifeHours: 12 }`; `scoreCandidate(input: { metrics; publishedAt: Date; crossSourceCount: number; upvoteRatio?: number }, now: Date, w?: ScoringWeights): { velocity; engagementRate; recencyDecay; viralScore }`.

Formula (document as a JSDoc block in the file):
```
hours        = max(1/60, (now - publishedAt) / 3_600_000)
engagement   = likes + comments + upvotes + shares        (missing = 0)
velocity     = log10(1 + engagement / hours)
engagementRate = views > 0 ? (likes + comments) / views : (upvoteRatio ?? 0)
recencyDecay = 0.5 ** (hours / halfLifeHours)
viralScore   = (w.velocity*velocity + w.engagement*engagementRate*10 + w.crossSourceBoost*(crossSourceCount-1)) * recencyDecay
```

- [ ] **Step 1: Write failing tests:**
```ts
const now = new Date("2026-12-03T12:00:00Z");
const r = scoreCandidate({ metrics: { views: 100_000, likes: 5_000, comments: 1_000 }, publishedAt: new Date("2026-12-03T10:00:00Z"), crossSourceCount: 1 }, now);
expect(r.velocity).toBeCloseTo(3.4773, 3);
expect(r.engagementRate).toBeCloseTo(0.06, 5);
expect(r.recencyDecay).toBeCloseTo(0.8909, 3);
expect(r.viralScore).toBeCloseTo(3.632, 2);
expect(scoreCandidate({ metrics: {}, publishedAt: now, crossSourceCount: 1 }, now).viralScore).toBe(0);
expect(scoreCandidate({ metrics: { views: 0, likes: 1 }, publishedAt: new Date(now.getTime() + 60_000), crossSourceCount: 1 }, now).velocity).toBeGreaterThan(0); // future timestamp clamps
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): viral scoring`.

### Task 7: LLM port + safety filter

**Files:**
- Create: `packages/core/src/llm/{port.ts,anthropic-port.ts,fake-port.ts}`, `packages/core/src/safety/{keywords.ts,classify.ts}`
- Test: `packages/core/src/safety/__tests__/classify.test.ts`, `packages/core/src/llm/__tests__/structured.test.ts`

**Interfaces:**
- Produces:
  - `interface LlmPort { structured<T>(args: { system: string; user: string; schema: z.ZodType<T>; toolName: string; maxTokens?: number }): Promise<{ value: T; inputTokens: number; outputTokens: number; costUsd: number }> }` — Anthropic tool-use with `tool_choice: {type:"tool"}`; JSON from the tool input is Zod-parsed; on parse failure retries with the Zod error appended, max 2 retries, then throws `LlmStructuredOutputError`.
  - `classifySafety(llm, candidate: Pick<TrendCandidate,"title"|"summary">, banned: string[]): Promise<{ safe: boolean; flags: string[] }>` — keyword pass (English + Tamil terms per category in `keywords.ts`) short-circuits to unsafe; otherwise LLM classification constrained to the `banned` list.
- Pricing table for `costUsd` lives in `anthropic-port.ts` keyed by model id; unknown model → cost 0 and a pino warn.

- [ ] **Step 1: Write failing tests:**
```ts
expect((await classifySafety(neverCalledLlm, { title: "கோவில் திருவிழாவில் கூட்ட நெரிசல்: 5 பேர் பலி", summary: "" }, BANNED)).flags).toContain("death");
expect((await classifySafety(neverCalledLlm, { title: "Election rally chaos", summary: "" }, BANNED)).safe).toBe(false);
expect((await classifySafety(llmReturning({ safe: true, flags: [] }), { title: "Bengaluru traffic meme", summary: "" }, BANNED)).safe).toBe(true);
it("structured retries twice on malformed output then throws", async () => { /* fake client returns invalid 3x → calledTimes(3), LlmStructuredOutputError */ });
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): llm port and safety filter`.

### Task 8: Scout node (YouTube trending)

**Files:**
- Create: `packages/core/src/agents/scout.ts`, `packages/core/src/agents/normalize/youtube.ts`
- Test: `packages/core/src/agents/__tests__/scout.test.ts`, fixtures `__fixtures__/yt-most-popular-IN.json`

**Interfaces:**
- Consumes: `runTool`, `scoreCandidate`, `classifySafety`, `TrendCandidate`.
- Produces: `runScout(deps: { composio; llm; now }, input: { channel: ChannelRow; ctx: ToolCtx; topN?: number }): Promise<TrendCandidate[]>`.
  - Calls `YOUTUBE_LIST_MOST_POPULAR_VIDEOS { regionCode, maxResults: 50, part: "snippet,statistics" }` — read-only, uses any valid account for the channel (`ctx`); does **not** need the identity guard.
  - `normalizeYouTube(item): TrendCandidate` → `source: "youtube"`, `sourceUrl: https://www.youtube.com/watch?v=<id>`, metrics from `statistics` (string → number), `crossSourceCount: 1`, `factCheck.status: "unchecked"`.
  - Drops unsafe (flags kept on dropped items only in logs), sorts by `viralScore` desc, returns top `topN` (default 10).

- [ ] **Step 1: Write failing tests:** fixture with 12 items incl. one "funeral" title → result length 10, none with that title, sorted desc, every `sourceUrl` matches `/^https:\/\/www\.youtube\.com\/watch\?v=/`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): scout node for youtube trending`.

### Task 9: Tamil text utilities

**Files:**
- Create: `packages/core/src/text/{graphemes.ts,overlap.ts,caption-chunks.ts}`
- Test: `packages/core/src/text/__tests__/text.test.ts`

**Interfaces:**
- Produces: `graphemes(s: string): string[]` (Intl.Segmenter `ta`, granularity grapheme); `ngramOverlap(candidate: string, source: string, n = 4): number` (fraction 0–1 of candidate grapheme n-grams found in source, after NFC + lowercase + whitespace collapse); `chunkWords(words: WordTiming[], maxGraphemes = 14): CaptionChunk[]` where `WordTiming = { text: string; startSec: number; endSec: number }`, `CaptionChunk = { words: WordTiming[]; startSec; endSec }`.

- [ ] **Step 1: Write failing tests:**
```ts
expect(graphemes("கொ")).toEqual(["கொ"]);                 // consonant + vowel sign = 1 cluster
expect(graphemes("க்ஷ")).toHaveLength(1);                  // virama conjunct
expect(graphemes("👨‍👩‍👧")).toHaveLength(1);
expect(ngramOverlap("abcdefgh", "abcdefgh")).toBe(1);
expect(ngramOverlap("முற்றிலும் புதிய வரி", "பழைய செய்தி தலைப்பு")).toBeLessThan(0.1);
const chunks = chunkWords(words("நான் இன்னைக்கு ஆபீஸ் போகல 😂 ஏன்னா மழை"), 14);
chunks.forEach(c => expect(c.words.length).toBeGreaterThan(0)); // never empty, never split a word
expect(chunks.flatMap(c => c.words).map(w => w.text).join(" ")).toBe("நான் இன்னைக்கு ஆபீஸ் போகல 😂 ஏன்னா மழை");
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): tamil grapheme, overlap and caption chunking`.

### Task 10: Creator node

**Files:**
- Create: `packages/core/src/agents/creator/{creator.ts,prompts.ts,critique.ts,tones.ts}`
- Test: `packages/core/src/agents/creator/__tests__/creator.test.ts`

**Interfaces:**
- Consumes: `LlmPort.structured`, `ContentDraft`, `ngramOverlap`.
- Produces:
  - `TONE_PRESETS` record: `sarcastic, deadpan, roast, observational, desi-relatable, mock-documentary` → one-paragraph style guide each (roast: "punch up, never down").
  - `generateDrafts(deps, input: { candidate: TrendCandidate; channel: ChannelRow; feedback?: string; only?: { draftId: string; previous: ContentDraft } }): Promise<ContentDraft[]>` → 3 drafts (or 1 when `only`), distinct `angle`, tones cycled from `channel.tonePresets`.
  - Critique: `critique(llm, draft, sourceText): Promise<DraftScores>`; `originality` is overridden by code: `ngramOverlap(scriptText, sourceText) < 0.10 ? llmScore : 0`.
  - Threshold: draft regenerates once if any of `hook, jokeDensity, clarity, originality < 6` or `policyRisk > 4`; second result is kept regardless and its low scores surface in `riskNotes`.
  - `estDurationSec` = sum of beat lengths at 2.4 Tamil words/sec (English 2.7); computed in code, not by the LLM.
- Prompt rules in `prompts.ts` (system prompt text is the deliverable here): spoken Tamil, no literal translation, Tanglish only when `allowTanglish`, never quote source text, include `sourceAttribution = candidate.sourceUrl`, hook ≤ 8 words, 45–60 s.

- [ ] **Step 1: Write failing tests** (fake LLM scripted per call):
```ts
it("returns 3 drafts with distinct angles", …);
it("regenerates a draft scoring hook=3 exactly once", async () => { /* llm.structured called: 1 gen + 3 critique + 1 regen + 1 critique */ });
it("zeroes originality when overlap ≥ 10%", …);
it("rewrite with `only` returns exactly 1 draft keeping draftId", …);
it("feedback text is included in the user prompt", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): creator node with critique pass`.

### Task 11: Producer — voiceover + timings

**Files:**
- Create: `packages/core/src/agents/producer/{tts.ts,alignment.ts,storage.ts}`
- Test: `packages/core/src/agents/producer/__tests__/tts.test.ts`

**Interfaces:**
- Consumes: `runProxy`, `WordTiming`.
- Produces:
  - `interface BlobStore { putFile(key: string, localPath: string, contentType: string): Promise<void>; presignGet(key: string, ttlSec: number): Promise<string> }`; `createS3BlobStore(env)`.
  - `synthesize(deps, input: { text: string; voiceId: string; ctx: ToolCtx; outPath: string }): Promise<{ audioPath: string; words: WordTiming[]; durationSec: number }>` — `POST /v1/text-to-speech/{voiceId}/with-timestamps` via `runProxy` with `{ text, model_id: "eleven_multilingual_v2", output_format: "mp3_44100_128" }`; writes `audio_base64` to `outPath` immediately.
  - `charsToWords(alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): WordTiming[]` — word = maximal run of non-whitespace chars; start = first char start, end = last char end.
  - `class VoiceoverTooLongError extends Error { durationSec }` thrown when `durationSec > 60`.

- [ ] **Step 1: Write failing tests:**
```ts
expect(charsToWords(align("நான் போகல"))).toEqual([{ text: "நான்", startSec: 0, endSec: 0.4 }, { text: "போகல", startSec: 0.5, endSec: 1.0 }]);
it("throws VoiceoverTooLongError for 61.2s audio", …);
it("writes decoded mp3 bytes to outPath", …);
it("rejects text > 5000 chars before calling the port", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): elevenlabs voiceover with timestamps`.

### Task 12: Remotion compositions + render

**Files:**
- Create: `packages/video/src/{Root.tsx,Short.tsx,Thumbnail.tsx,captions.tsx,render.ts,index.ts}`, `packages/video/assets/{fonts/NotoSansTamil-Bold.ttf,music/*.mp3,sfx/*.mp3,LICENSES.md}`
- Test: `packages/video/src/__tests__/render.test.ts`

**Interfaces:**
- Consumes: `CaptionChunk`, `chunkWords`, `Beat`.
- Produces:
  - `ShortProps = { audioSrc: string; words: WordTiming[]; beats: Beat[]; durationSec: number; captionStyle: "bold-pop"|"clean"; musicSrc?: string; punchlineTimesSec: number[] }`
  - `renderShort(props: ShortProps, outPath: string, onProgress?: (p: number) => void): Promise<{ path: string; renderHash: string }>`; `renderThumbnail(text: string, outPath: string): Promise<string>`.
  - `computeRenderHash(props)` = sha256 of canonical JSON of props + audio file bytes hash + `packages/video` package version.
- Visual rules: captions inside 1080×1920 safe area (top 250px / bottom 400px clear), active word highlighted, emoji pop + SFX at `punchlineTimesSec`, music ducked to −18 dB under voice, gradient motion background (no generated images).

- [ ] **Step 1: Write failing tests** (skipped when `ffprobe` absent, with a clear skip message):
```ts
it("renders 3s fixture at 1080x1920 h264 30fps", async () => {
  const { path } = await renderShort(fixtureProps(3), tmp("s.mp4"));
  expect(await ffprobe(path)).toMatchObject({ width: 1080, height: 1920, codec: "h264", fps: 30 });
});
it("thumbnail is 1280x720 png", …);
it("same props → same renderHash", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(video): short and thumbnail compositions`.

### Task 13: Publisher node

**Files:**
- Create: `packages/core/src/agents/publisher/{publisher.ts,quota.ts,status-update.ts}`
- Test: `packages/core/src/agents/publisher/__tests__/publisher.test.ts`

**Interfaces:**
- Consumes: `runTool`, `runProxy`, `assertChannelIdentity`, `BlobStore`, `GateBDecision`, db.
- Produces:
  - `publish(deps, input: { runId; channel: ChannelRow; draft: ContentDraft; videoPath; thumbnailPath; renderHash; decision: GateBDecision }): Promise<UploadResult>` where `UploadResult = { videoId; url; privacyStatus; publishAt: string | null; syntheticFlagSet: boolean; thumbnailSet: boolean }`.
  - Order: identity guard → quota check (throw `QuotaExceededError` before any write) → idempotency lookup (return stored result if `uploads.idempotencyKey = sha256(draftId + renderHash)` exists) → `stageFile` → `YOUTUBE_MULTIPART_UPLOAD_VIDEO` (private; on status 404 from staged ref re-stage once) → proxy `PUT /youtube/v3/videos?part=status` with `{ id, status: { privacyStatus, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, publishAt? } }` (`privacyStatus` = `public` for publishNow, `private` + `publishAt` for schedule, `private` otherwise) → thumbnail via `putFile` + `presignGet(900)` + `YOUTUBE_UPDATE_THUMBNAIL` → verify with `YOUTUBE_GET_VIDEO_DETAILS_BATCH` → persist.
  - If the status PUT fails: `syntheticFlagSet=false`; for `schedule`, enqueue fallback via injected `schedulePublicFlip(videoId, publishAtUtc)`; for `publishNow`, call `YOUTUBE_UPDATE_VIDEO { privacy_status: "public" }`.
  - Description built in code: `draft.description + "\n\n" + hashtags + "\n\nInspired by: " + draft.sourceAttribution`.
  - `quota.ts`: `QUOTA_COSTS` (`videos.insert`, `videos.update`, `thumbnails.set`, `videos.list`, `channels.list`) — fill from the current YouTube Data API quota calculator at implementation time and cite the URL in a comment; daily cap default 10 000; quota day = date in `America/Los_Angeles`.
- [ ] **Step 1: Write failing tests:**
```ts
it("never uploads when identity guard fails", …);           // execute(UPLOAD) not called
it("returns stored result on repeated idempotency key", …);  // upload called once across 2 publishes
it("re-stages once on 404 then succeeds", …);               // stageFile calledTimes(2)
it("throws after second 404", …);
it("uploads private then sets public for publishNow", …);   // upload args privacyStatus === "private"
it("falls back to schedulePublicFlip when status PUT fails on schedule", …);
it("blocks when units would exceed daily cap", …);
it("description ends with Inspired by: <sourceUrl>", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): publisher with guard, idempotency, quota`.

### Task 14: LangGraph graph with two gates

**Files:**
- Create: `packages/core/src/graph/{graph.ts,nodes.ts,checkpointer.ts,events.ts}`
- Test: `packages/core/src/graph/__tests__/graph.test.ts`

**Interfaces:**
- Consumes: all agents above; `GraphState`, `GateADecision`, `GateBDecision`.
- Produces:
  - `buildGraph(deps: GraphDeps): CompiledGraph` with nodes `scout, pickCandidate (interrupt when no selectedCandidateId), creator, gateA (interrupt), producer, gateB (interrupt), publisher`.
  - `GraphDeps = { composio; llm; db; blob; render: { short: typeof renderShort; thumbnail: typeof renderThumbnail }; emit: (e: ActivityEvent) => Promise<void>; now: () => Date; schedulePublicFlip }`
  - `startRun(graph, { runId, channelId, selectedCandidateId? })`, `resumeRun(graph, runId, resume: GateADecision | GateBDecision | { type: "pickCandidate"; candidateId: string })`.
  - `ActivityEvent = { runId; node; kind: "start"|"end"|"tool"|"error"|"gate"; message; latencyMs?; costUsd? }`; `emit` implementation (worker) = insert + `pg_notify('activity', json)`.
  - Routing: gateA `rewrite` → creator with `rewriteTarget`; `regenerateAll` → creator; `reject` → END (`status: "rejected"`); `approve` → producer. gateB `sendBack` → creator with feedback; others → publisher. Producer `VoiceoverTooLongError` → creator with feedback `"Voiceover was {n}s; trim to ≤ 55 s."`.
  - Producer skips render when a `renderJobs` row with the same `renderHash` is `done`.

- [ ] **Step 1: Write failing tests** (fakes for every port; `MemorySaver` for unit tests, plus one test on `PostgresSaver`):
```ts
it("stops at gateA with 3 drafts", …);                       // state.status === "awaiting_gate_a"
it("rewrite regenerates only the targeted draft and appends rewriteHistory", …);
it("approve with edits flows to gateB with edited title", …);
it("voiceover > 60s routes back to creator with trim feedback", …);
it("resumes after process restart from PostgresSaver", async () => { /* build graph twice with same DB, resume on second instance */ });
it("resume after crash in producer does not re-render existing renderHash", …);
it("reject ends run with status rejected", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(core): langgraph pipeline with hitl gates`.

### Task 15: Worker

**Files:**
- Create: `apps/worker/src/{index.ts,queues.ts,graph-runner.ts,publish-flip.ts,env.ts,startup.ts}`
- Test: `apps/worker/src/__tests__/graph-runner.test.ts`

**Interfaces:**
- Consumes: `buildGraph`, `startRun`, `resumeRun`, `verifySlugs`.
- Produces: queue names `graph` (jobs `start {runId, channelId, selectedCandidateId?}` / `resume {runId, resume}`), `publish-flip {videoId, channelId}` (delayed); `enqueueGraphJob(job)` exported from `@viralforge/core/queues` so web can import it.
  - `graph` concurrency 1 per `runId` (BullMQ job id = `${runId}:${seq}`; group by runId via `jobId` prefix + lock in Redis `run-lock:{runId}` 10 min).
  - Startup: env Zod-validated, `verifySlugs` (skipped with fake externals), exits non-zero on failure.
  - Render progress: Producer `onProgress` emits `ActivityEvent{kind:"tool", message:"render 42%"}` throttled to 1/s.

- [ ] **Step 1: Write failing tests** (real Redis + Postgres from docker-compose, fake externals): enqueue `start` → within 10 s run row status `awaiting_gate_a`; enqueue `resume approve` → `awaiting_gate_b`; two concurrent resumes for one run → second fails with lock error, state unchanged.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(worker): graph runner and queues`.

### Task 16: Web app — shell, auth, activity, Channels

**Files:**
- Create: `apps/web/src/app/{layout.tsx,page.tsx,(auth)/signin/page.tsx,channels/page.tsx,channels/[id]/page.tsx,api/activity/route.ts,api/channels/[id]/verify/route.ts}`, `apps/web/src/auth.ts`, `apps/web/src/components/{app-shell.tsx,activity-feed.tsx,kpi-cards.tsx,theme-toggle.tsx}`, `apps/web/src/lib/{db.ts,sse.ts}`
- Test: `apps/web/src/__tests__/{auth.test.ts,activity-route.test.ts,verify-route.test.ts}`

**Interfaces:**
- Consumes: `@viralforge/db`, `assertChannelIdentity`, `enqueueGraphJob`.
- Produces:
  - Auth: NextAuth v5 Google provider; `signIn` callback allows only `ALLOWED_EMAIL` (case-insensitive). Credentials provider `e2e` registered only when `E2E_AUTH=1 && NODE_ENV !== "production"`.
  - `GET /api/activity?runId=` — SSE; one dedicated `pg` client per connection `LISTEN activity`; 15 s heartbeat comment; releases client on abort.
  - `POST /api/channels/:id/verify` — runs identity guard for the channel's account and stores `youtubeChannelId` on first success; 409 with `{ expected, actual, actualTitle }` on mismatch.
  - Dashboard: KPI cards (runs today, awaiting approval, published this week, avg viral score) + activity feed + "Start run" button.
  - Design language per source spec (dark-first, glass cards on slate, violet→pink accent, Inter + JetBrains Mono, light toggle). Use `frontend-design` skill guidance when building components.

- [ ] **Step 1: Write failing tests:**
```ts
expect(await signInCallback({ user: { email: "Other@x.com" } })).toBe(false);
expect(await signInCallback({ user: { email: process.env.ALLOWED_EMAIL!.toUpperCase() } })).toBe(true);
it("activity route streams a NOTIFY payload as an SSE data line", …);
it("verify route returns 409 with actualTitle on mismatch", …);
```
- [ ] **Step 2–4:** FAIL → implement → PASS. Also `pnpm --filter web build` → success.
- [ ] **Step 5:** Commit `feat(web): shell, auth, activity feed, channels`.

### Task 17: Web app — Trend list + Approval Inbox

**Files:**
- Create: `apps/web/src/app/{trends/page.tsx,inbox/page.tsx,inbox/[runId]/page.tsx}`, `apps/web/src/app/api/runs/{route.ts,[runId]/resume/route.ts}`, `apps/web/src/app/api/media/[...key]/route.ts`, `apps/web/src/components/inbox/{draft-card.tsx,draft-editor.tsx,rewrite-dialog.tsx,gate-b-panel.tsx,version-list.tsx,use-shortcuts.ts}`
- Test: `apps/web/src/__tests__/resume-route.test.ts`

**Interfaces:**
- Consumes: `GateADecision`, `parseGateBDecision`, `enqueueGraphJob`.
- Produces:
  - `POST /api/runs` `{ channelId }` → creates run, enqueues `start`, returns `{ runId }`.
  - `POST /api/runs/:runId/resume` — body validated with the matching gate schema for the run's current status; 409 if the run isn't at that gate; enqueues `resume`; writes `approvals` row.
  - `GET /api/media/:key` — streams local MP4/PNG from `DATA_DIR` with Range support (video scrubbing), auth-protected.
  - Trends page: table (title, source icon, viral score bar, verification badge, published), "Send to Creator" → resume `pickCandidate`.
  - Inbox Gate A: 3 cards side by side (stacked on mobile), Approve / Edit inline / Rewrite with feedback / Regenerate all / Reject; shortcuts `1/2/3 A R E Esc`; optimistic status; version list per draft (diff view is Plan 2).
  - Inbox Gate B: vertical player, editable title/description/tags, Publish now (confirm dialog) / Schedule (IST picker → UTC) / Upload as private / Send back; disclosure checkbox shown when the run's last upload attempt reported `syntheticFlagSet=false`.
  - Sidebar badge = count of runs in `awaiting_gate_a|awaiting_gate_b`.

- [ ] **Step 1: Write failing tests:** resume route returns 409 for GateB body on a run at gate A; 400 with field error for schedule < 15 min; 202 and one enqueued job for valid approve.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(web): trends and approval inbox`.

### Task 18: Playwright e2e + README

**Files:**
- Create: `e2e/playwright.config.ts`, `e2e/approval-flow.spec.ts`, `README.md`
- Test: `e2e/approval-flow.spec.ts`

**Interfaces:**
- Consumes: everything; runs with `VIRALFORGE_FAKE_EXTERNALS=1`, `E2E_AUTH=1`, real Postgres/Redis/MinIO, real Remotion render of fake 3 s audio.

- [ ] **Step 1: Write the e2e:** sign in via e2e provider → set channel account `fake-goviralai` and Verify (fake returns matching channel) → Start run → Trends: Send top candidate → Inbox: press `2`, `E`, change title to `"புது தலைப்பு"`, save, `A` → wait for Gate B player (`video` element `readyState >= 1`) → Upload as private → expect "Uploaded" with fake `videoId` and title `"புது தலைப்பு"`; DB `uploads` has one row.
- [ ] **Step 2:** Run `pnpm test:e2e` → FAIL until wiring complete; fix wiring gaps (not tests) → PASS.
- [ ] **Step 3:** README: Mermaid architecture + graph diagrams; setup (docker compose, `.env`, migrate, seed); Composio setup — connect @GoViralAI (choose the brand channel on consent), connect own ElevenLabs key, copy connected account ids from the Composio dashboard into Channels / `ELEVENLABS_CONNECTED_ACCOUNT_ID`, click Verify; phone-verify channel for thumbnails; how to add a source (normaliser + scout fan-out + slug in `SLUGS` + snapshot); how to add a tone preset (`TONE_PRESETS` entry + channel setting).
- [ ] **Step 4:** Run full suite `pnpm typecheck && pnpm test && pnpm test:e2e` → all PASS; record counts in the commit message.
- [ ] **Step 5:** Commit `test(e2e): approval flow; docs: README`.
