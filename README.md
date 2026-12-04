# ViralForge

A self-hosted studio that turns **verified trending topics** into **original Tamil comedy Shorts** for [@GoViralAI](https://www.youtube.com/@GoViralAI). Nothing reaches YouTube without two human approvals, and every external app (YouTube, ElevenLabs, later Reddit and web search) is reached through **Composio**.

This is **slice 1**: one complete path, from YouTube trending (India) to a private upload. Reddit, web fact-checking, the Studio and Published pages, cost caps, notifications and the ⌘K palette come in Plan 2 (see `docs/superpowers/`).

## The console

**Mission control** shows the six agents (Scout, Writer, Critic, Voice, Render, Publisher) as live nodes, with your three approval gates between them:
- **Graph:** packets flow along the wire toward whichever agent is working, and a spotlight underneath shows what it is doing right now.
- **Thought stream:** each agent narrates its steps. You can expand any step to see its Composio and Claude calls, with latency, tokens and cost.
- **Run timeline:** shows where the time and money went.
- **Trends:** a radar that plots today's safe topics.
- **Gate A:** animated scores, the Critic's verdict and a beat scrubber for each draft.
- **⌘K / Ctrl+K:** jump anywhere or start a run.

All of this is driven by structured activity events (`agent`, `kind`, `detail`). The worker writes them to Postgres and `NOTIFY`s the SSE route.

## Architecture

```mermaid
flowchart LR
  subgraph web["apps/web (Next.js 15)"]
    UI[Dashboard · Trends · Approvals · Channels]
    API[/route handlers/]
    SSE[/api/activity SSE/]
  end
  subgraph worker["apps/worker"]
    GR[graph runner<br/>BullMQ]
    FLIP[publish-flip<br/>BullMQ, delayed]
  end
  subgraph core["packages/core"]
    G[LangGraph pipeline]
    C[Composio port<br/>runTool · runProxy · guard]
    L[LLM port<br/>Anthropic tool-use]
  end
  V[packages/video<br/>Remotion]
  PG[(Postgres<br/>data + checkpoints)]
  R[(Redis)]
  CMP{{Composio}}
  YT[YouTube]
  EL[ElevenLabs]

  UI --> API -->|enqueue| R --> GR --> G
  G --> C --> CMP --> YT & EL
  G --> L
  G --> V
  G -->|INSERT + NOTIFY| PG -->|LISTEN| SSE --> UI
  API --> PG
  FLIP --> C
```

```mermaid
stateDiagram-v2
  [*] --> scout
  scout --> pick: candidates
  pick --> creator: you pick a topic
  creator --> gateA: 3 drafts (critiqued)
  gateA --> creator: rewrite / regenerate all
  gateA --> producer: approve (+ edits)
  gateA --> [*]: reject
  producer --> creator: voiceover > 60 s
  producer --> gateB: MP4 + thumbnail
  gateB --> creator: send back
  gateB --> publisher: publish now / schedule / private
  publisher --> [*]
```

`pick`, `gateA` and `gateB` are LangGraph `interrupt()`s persisted by the Postgres checkpointer, so a waiting run survives worker restarts. A failed step can be resumed from the run page.

### Safety rails built into the code

- **Channel identity guard.** Before every YouTube write, `YOUTUBE_LIST_CHANNELS {mine:true}` must return the channel's pinned ID, otherwise the write is refused. Uploads can't land on another channel, even when a Composio default account points elsewhere.
- **Private first.** Every upload goes up as `private`. Going public uses `videos.update(part=status)` through `COMPOSIO_PROXY_EXECUTE`, which also sets `selfDeclaredMadeForKids: false` and `containsSyntheticMedia: true`. The typed Composio tools can't set these fields.
- **No public video without the AI-content label.** If YouTube rejects that status update, the video stays private and the run is blocked. The run page then asks you to tick *Altered or synthetic content* in YouTube Studio and confirm before it publishes or schedules the video.
- **Sources are inspiration only.** Only titles, descriptions and stats are read. No third-party media is downloaded. The description always ends with `Inspired by: <source>`.
- **Unsafe topics are dropped before writing.** Banned categories go through a Tamil + English keyword filter and then an LLM check.
- **Quota guard.** Since the API changed on 2026-11-12, `videos.insert` has its own bucket of 100 calls/day, separate from the 10,000-unit pool. Both are tracked per channel per Pacific-time day.
- **Idempotent upload.** The upload key is `sha256(draftId:renderHash)`, and the upload call itself is never auto-retried, because a timed-out upload may already exist on YouTube. Voiceovers are cached, so a retried run re-renders nothing.
- **Runs don't get stranded.**
  - A stale or invalid gate decision reopens the gate.
  - Jobs wait out a run lock instead of dying. The lock is renewed while a job runs and expires about 2 minutes after a crash.
  - **Resume** is offered for failed runs and for runs that have gone quiet for 15 minutes.
  - A channel-account mismatch marks the run *blocked* and points you to the Channels page.

## Setup

Requirements: Node 22, pnpm 10, Docker (or local Postgres 16 + Redis 7), ffmpeg, and Chrome or Chrome for Testing for Remotion.

```bash
pnpm install
cp .env.example .env              # fill it in (see below)
ln -s ../../.env apps/web/.env.local
docker compose up -d              # postgres, redis, minio (+ bucket)
pnpm db:migrate && pnpm db:seed   # seeds the @GoViralAI channel
pnpm --filter @viralforge/worker dev   # terminal 1
pnpm --filter @viralforge/web dev      # terminal 2 → http://localhost:3000
```

To try everything without real accounts, set `VIRALFORGE_FAKE_EXTERNALS=1` and `E2E_AUTH=1`. Composio and Anthropic are then replaced by deterministic fakes, the voiceover is silent audio, and `/signin` shows a test sign-in.

### Connect your apps in Composio

1. **YouTube (@GoViralAI).** In the Composio dashboard, connect YouTube. On Google's consent screen, **choose the GoViralAI channel**. If it is a Brand Account, pick it explicitly, or you will connect your personal channel again. Copy the connected account id (`ca_…`).
2. **Channel record.** In ViralForge, go to **Channels → GoViralAI**, paste the id and click **Verify account**. Verification pins the YouTube channel ID, and from then on every write is checked against it. Phone-verify the YouTube channel too, because YouTube requires that for custom thumbnails.
3. **ElevenLabs.** Connect it with **your own API key**. The Composio-provided account has no `/with-timestamps` endpoint and only 40 curated voices. Put the connected account id in `ELEVENLABS_CONNECTED_ACCOUNT_ID`, and a Tamil-capable voice id on the channel or in `ELEVENLABS_DEFAULT_VOICE_ID`.
4. **Trending reads (optional).** `YOUTUBE_READ_CONNECTED_ACCOUNT_ID` lets the scout read trending before @GoViralAI is connected. Any YouTube account works, because these calls are read-only.

On start, the worker checks every slug it uses against `packages/core/src/composio/snapshot.json` and exits, listing each difference, if a slug is missing or its required inputs changed.

### Thumbnails need a public URL

`YOUTUBE_UPDATE_THUMBNAIL` takes a URL that YouTube must be able to fetch. In production, set the `S3_*` variables to a bucket YouTube can reach (R2 or S3). Without them, thumbnails are served from `/api/media`, which only works locally, and the upload reports `thumbnailSet: false`.

## Tests

```bash
pnpm typecheck
pnpm test                                  # unit + integration (needs Postgres + Redis)
PW_CHROME=/usr/bin/google-chrome pnpm test:e2e
```

The e2e test starts the real Next.js app and worker against a fresh `viralforge_e2e` database. It signs in, verifies the channel, scans, picks a topic, edits and approves draft 2 with the keyboard, renders a real Remotion Short, uploads it privately (fake YouTube), and checks the database.

## Extending

### Add a trend source
1. Find its slugs with Composio tool search and add them to `SLUGS` (`packages/core/src/composio/slugs.ts`) and `snapshot.json`.
2. Write a normaliser to `TrendCandidate` in `packages/core/src/agents/normalize/` (see `youtube.ts`). It must normalise every response shape the tool returns. Reddit, for example, has two.
3. Fan out to it in `runScout` and give it a fixture-based test like `scout.test.ts`.

### Add a tone preset
1. Add the name to `TonePreset` in `packages/core/src/schemas/draft.ts`.
2. Add its style guide to `TONE_PRESETS` in `packages/core/src/agents/creator/tones.ts`.
3. Add it to `TONES` in `apps/web/src/components/channel-form.tsx` so it can be ticked per channel.

## Layout

```
apps/web        Next.js 15 UI, SSE, route handlers, Auth.js (single allowed Google email)
apps/worker     BullMQ graph runner + scheduled publish flips
packages/core   Composio/LLM ports, schemas, scoring, safety, agents, LangGraph graph, queues
packages/db     Drizzle schema, migrations, seed
packages/video  Remotion Short (1080×1920@30) + thumbnail (1280×720); bundled fonts and generated audio
e2e/            Playwright
```
