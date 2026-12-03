# ViralForge — Design

**Date:** 2026-12-03 · **Owner:** Kumara guru · **Status:** Draft for approval
**Source spec:** "Build Prompt — ViralForge" (pasted 2026-12-03). This doc records what that spec leaves open, what live Composio checks changed, and the decisions taken since. Where this doc is silent, the source spec stands.

---

## 1. Intent

A self-hosted studio that turns *verified* viral topics into **original Tamil comedy/sarcasm Shorts** for the new channel **@GoViralAI**, with a human approving every script and every final video before anything reaches YouTube.

Success = a Short goes from "trend found" to "private upload on @GoViralAI" with two clicks of approval and no manual editing tools in between.

## 2. Goals / non-goals / anti-goals

**Goals**
- Scout → Creator (3 drafts) → Gate A → Producer → Gate B → Publisher, as a durable LangGraph state machine that survives restarts.
- Tamil-first: natural spoken Tamil, Tamil voice, word-level karaoke captions.
- Everything external goes through Composio, with the connected account ID always explicit.

**Non-goals (for v1)**
- English output for @GoViralAI (the language enum stays `"ta" | "en"` so it's a settings change later).
- X/Twitter, Google Trends, Hacker News sources (behind feature flags, off).
- Telegram/Slack notifications (Gmail via Composio only; others behind flags).

**Anti-goals — the build fails if any of these happen, even if it "works"**
- An upload lands on **Swamy Saranam** (or any channel other than the one chosen). Both currently connected YouTube accounts resolve to Swamy Saranam and one is Composio's default.
- Any third-party footage or audio is downloaded or re-uploaded.
- Religious, communal, political, tragedy, minor or medical topics reach the Creator.
- Something goes public without a human clicking Publish in Gate B.

## 3. Constraints found during live Composio verification (2026-12-03)

| # | Finding | Consequence |
|---|---|---|
| C1 | All 13 slugs in the source spec exist. | Startup slug check will pass today; keep it. |
| C2 | `REDDIT_GET_R_TOP` is **deprecated**. | Use the Reddit post-retrieval tool with `sort=top` + `time_filter`; resolve its exact slug at startup via tool search. Keep the response normaliser for both shapes. |
| C3 | `YOUTUBE_MULTIPART_UPLOAD_VIDEO` accepts only `title, description, tags, categoryId, privacyStatus, videoFile{name,mimetype,s3key}`. `YOUTUBE_UPDATE_VIDEO` adds nothing for status. | No `publishAt`, `selfDeclaredMadeForKids` or synthetic-media flag via typed tools. See §5.4. |
| C4 | `YOUTUBE_UPDATE_THUMBNAIL` takes a **public `thumbnailUrl`**, not a staged file; channel must be phone-verified. | Thumbnail PNG must be hosted at a short-lived public URL (S3-compatible bucket, presigned GET). |
| C5 | Composio-provided ElevenLabs: 40 curated voices, `eleven_multilingual_v2` only, MP3 44.1k/128, ≤ 5,000 chars, no timestamps. | Decision §4.2: connect the user's own ElevenLabs key. |
| C6 | Composio YouTube accounts: `youtube_throe-uncask` (default) and `youtube_loglet-munt`, **both Swamy Saranam**. @GoViralAI not connected. | Hard guard §5.5. User must connect @GoViralAI (pick the brand channel on Google consent). |
| C7 | Source spec's default model `claude-sonnet-4-5` is outdated. | Default `LLM_MODEL=claude-sonnet-5-5`, configurable. |

## 4. Approaches considered

### 4.1 Build order

| Option | Trade-off |
|---|---|
| A. Full spec in listed order | Risky publish-path unknowns (C3, C4, C6) proven last. |
| **B. Thin end-to-end slice first, then widen** ← chosen | Dashboard sparse early; every unknown proven in the first slice. |

Slice 1: YouTube trending → Creator ×3 → Gate A → TTS + Remotion render → Gate B → **private** upload to @GoViralAI → thumbnail → verify. Then widen in this order: Reddit + Parallel + clustering/fact-check → scoring UI (Trend Radar) → Studio re-render → quota/cost caps → Published library → notifications → command palette and polish.

### 4.2 Tamil word-level captions

| Option | Trade-off |
|---|---|
| **a. ElevenLabs `POST /v1/text-to-speech/{voice_id}/with-timestamps` via `COMPOSIO_PROXY_EXECUTE` on the user's own ElevenLabs connection** ← chosen | Exact char-level timing from the TTS call itself; requires own key (also unlocks all voices). |
| b. Composio TTS + MMS forced alignment (Python sidecar) ← fallback | Extra service + ~1 GB model; drift on fast delivery. |
| c. Sentence captions from duration | No karaoke; looks cheap. |

Implementation keeps (b) out of v1 but behind an interface `CaptionTimer` so it can drop in.

*Decision note:* the user moved on to the repo name without objecting; B + a are recorded as Claude's recommendation, pending the user's approval of this doc.

## 5. Design

### 5.1 Repo layout (pnpm + Turborepo)

```
apps/web        Next.js 15 App Router, React 19, Tailwind v4, shadcn/ui, SSE routes, NextAuth
apps/worker     BullMQ workers: scan, graph-runner, render, upload, publish-at; Remotion bundle
packages/core   composio.ts, runTool, slug verification, Zod schemas, scoring, agents, LangGraph graph
packages/db     Drizzle schema, migrations, seed (@GoViralAI channel)
packages/video  Remotion compositions (Short 1080×1920@30, Thumbnail 1280×720)
e2e/            Playwright
docker-compose.yml  postgres:16, redis:7, minio (S3-compatible, for thumbnails + MP4 staging)
```

### 5.2 Graph

Nodes: `scout → creator → gateA(interrupt) → producer → gateB(interrupt) → publisher`, with `gateA --rewrite--> creator` (single draft) and `gateA --regenerateAll--> creator`, `gateB --sendBack--> creator`. Postgres checkpointer (`@langchain/langgraph-checkpoint-postgres`). `thread_id = runId`. Every node writes `runs.status` and emits `pg_notify('activity', …)`; SSE route relays.

The graph runs inside the worker (`graph-runner` queue), never in a Next.js request. The web app resumes a gate by enqueueing `{runId, resume: Command}`.

### 5.3 Composio layer

- `runTool<T>(slug, args, { userId, connectedAccountId, outputSchema })` — Zod-validates output, retries 429/5xx (exp. backoff + full jitter, max 4), records `tool_calls`, emits activity.
- `runProxy(...)` — same wrapper around `COMPOSIO_PROXY_EXECUTE` for raw endpoints (C3, §4.2).
- Startup: verify every slug with `getRawComposioToolBySlug`; compare required input fields against a pinned snapshot; fail fast with a diff.

### 5.4 Publishing (adjusted for C3/C4)

1. Stage MP4 with the SDK file helper → `YOUTUBE_MULTIPART_UPLOAD_VIDEO`, `privacyStatus: "private"` **always**, explicit `connectedAccountId`. Re-stage on 404.
2. Via proxy `PUT /youtube/v3/videos?part=status`: `selfDeclaredMadeForKids=false`, `containsSyntheticMedia=true`, and `publishAt` when scheduled. If the proxy rejects the synthetic-media field, Gate B shows a blocking checklist item "Tick *Altered or synthetic content* in YouTube Studio" that must be confirmed before the run is marked done.
3. Scheduling: primary = YouTube `publishAt` (set in step 2). Fallback if step 2 fails = BullMQ delayed `publish-at` job that flips `privacyStatus` to `public` with `YOUTUBE_UPDATE_VIDEO`.
4. Thumbnail: upload PNG to MinIO/S3, presign GET (15 min) → `YOUTUBE_UPDATE_THUMBNAIL`.
5. Verify with `YOUTUBE_GET_VIDEO_DETAILS_BATCH` (`status,snippet`); store `videoId`, URL, final status.
6. Idempotency key `sha256(draftId + renderHash)`, unique index on `uploads.idempotency_key`.
7. Quota: per channel per UTC-Pacific day (YouTube resets at midnight PT); unit costs in a config table, confirmed against current docs at build time.

### 5.5 Channel identity guard (anti-goal #1)

Before any write tool: call `YOUTUBE_LIST_CHANNELS {mine:true}` on the channel's `connectedAccountId` and assert the returned channel ID equals `channels.youtube_channel_id`. Mismatch → hard fail, run marked `blocked`, no upload. Result cached 10 min. Channels page shows the resolved channel title/handle next to each connected account so the mix-up is visible.

### 5.6 Tamil specifics

- Creator system prompt: spoken Chennai-neutral Tamil, short sentences, Tanglish off unless `channels.allow_tanglish`.
- Fonts: Noto Sans Tamil (bold) for captions/thumbnail, bundled locally for deterministic Remotion renders.
- Originality: n-gram overlap computed on normalised Tamil graphemes (Intl.Segmenter), < 10 % vs source text.
- Caption chunking by grapheme clusters, never splitting a Tamil syllable.

### 5.7 Seed

One channel: `@GoViralAI`, `language=ta`, `regionCode=IN`, tones `sarcastic, deadpan, desi-relatable`, banned `religion, communal, politics, tragedy, death, minors, medical`, autopilot off, Gate B manual, `composio_connected_account_id=null` (publishing disabled until set and verified per §5.5).

### 5.8 Assets

Music bed and SFX: ships with a small set of CC0 files under `packages/video/assets/` plus a per-channel asset library folder. No generated images in v1; backgrounds are gradient/motion templates + channel asset library (keeps synthetic-visual disclosure scope = voice only).

## 6. Left to the builder

Component structure, exact Tailwind tokens within the stated design language, chart choices, log field names, test fixture shapes, retry tuning beyond the stated limits.

## 7. Open items needing the user (not blocking the build)

1. Connect @GoViralAI in Composio (brand channel on consent screen); optionally remove the duplicate Swamy Saranam connection.
2. Connect own ElevenLabs key in Composio; choose a Tamil voice.
3. Grant push access: install the Claude GitHub App on `kumaraguruj/ViralForge` (pushes are refused today).
4. Phone-verify @GoViralAI for custom thumbnails.
