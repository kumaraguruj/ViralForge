# ViralForge

A self-hosted studio that turns **verified trending topics** into **original Tamil comedy Shorts** for [@GoViralAI](https://www.youtube.com/@GoViralAI). Nothing reaches YouTube without two human approvals, and every external app (YouTube, ElevenLabs, later Reddit and web search) is reached through **Composio**.

This is **slice 1**: one complete path, from YouTube trending (India) to a private upload. Reddit, web fact-checking, the Studio and Published pages, cost caps, notifications and the ⌘K palette come in Plan 2 (see `docs/superpowers/`).

## The console

**Mission control** shows the **Director** at the hub, with one spoke to each of the six agents (Scout, Writer, Critic, Voice, Render, Publisher) and one to you:
- **Hub:** agents never connect to each other. The only lit spoke is the exchange the Director is running right now, and beside the hub the Director shows its latest call, the brief it sent and its recent calls. A spotlight underneath shows what the active agent is doing.
- **Thought stream:** each agent narrates its steps. You can expand any step to see its Composio and Claude calls, with latency, tokens and cost.
- **Run timeline:** shows where the time and money went.
- **Trends:** a radar that plots today's safe topics.
- **Gate A:** animated scores, the Critic's verdict and a beat scrubber for each draft.
- **⌘K / Ctrl+K:** jump anywhere or start a run.

**Channel settings** (Channels page) make the studio product-ready: nothing about a creator's channel is built in.
- **Name:** channel name and YouTube handle are editable and used everywhere. Renaming never weakens the channel check, which matches the verified YouTube channel ID.
- **Topics:** the Scout either *prefers* them (on-topic trends first) or keeps *only* them. The same AI call that screens a trend for safety says which topics it matches, so topics add no cost.
- **Closing call to action:** spoken and shown as the last beat of every Short; `{channel}` becomes the channel name.
- **Schedule:** start runs automatically on chosen days and times in the channel's time zone (up to six a day). Each scheduled run still stops at your pick and both approvals, and a start is skipped while a run is still waiting for you, so approvals never pile up. The worker keeps one BullMQ job scheduler per start time and rebuilds them from the database on every start. Gate B's scheduled publish time uses the same time zone.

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
flowchart TB
  D((Director))
  START([start]) --> D
  D <-->|brief / report| Scout
  D <-->|brief / report| Writer
  D <-->|brief / report| Critic
  D <-->|brief / report| Voice
  D <-->|brief / report| Render
  D <-->|brief / report| Publisher
  D <-->|opens gate / your decision| You["You: pick · gate A · gate B"]
  D --> END([end])
```

**The Director runs every exchange.** The graph is a hub and spoke: the run starts at the Director, every agent and gate reports only to the Director, and only the Director dispatches the next step. Each agent acts on a brief the Director wrote for it and refuses to run without one (`assertBrief`). No agent hands work to another or opens a gate. The Director's policy (`decideNext`) is deterministic and costs no LLM calls:

| After | The Director |
|---|---|
| start | briefs the Scout |
| Scout | opens your pick (rescans once if nothing safe came back, then stops the run) |
| your pick | briefs the Writer for three angles |
| Writer | briefs the Critic to score the drafts |
| Critic | sends each draft below the bar back to the Writer once; if all three are still below it, asks for a fresh set once; then opens gate A |
| gate A | briefs Voice on the approved draft, or the Writer with your rewrite feedback |
| Voice | briefs Render, or sends a voiceover over the limit back to the Writer to trim |
| Render | opens gate B |
| gate B | briefs the Publisher, or the Writer with your send-back |
| Publisher | finishes, or holds the run for your AI-label confirmation |

A work step that fails once with a temporary error is retried once. The channel check, quota limits and guardrail violations are never retried. `assertTransition` locks the guardrails in code: you only see drafts the Critic scored, nothing is voiced or rendered without your gate A approval, and nothing is published without your gate B decision.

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
