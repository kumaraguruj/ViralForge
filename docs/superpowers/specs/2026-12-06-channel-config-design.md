# Configurable channel: name, topics, closing call to action

## Why
ViralForge is becoming a product, so nothing about one creator's channel may be built in. This is the first
piece: a channel's name, the topics it covers and how every Short signs off are settings, not code. Hosted vs
self-installed (accounts, billing, setup wizard) is decided later and builds on this.

## Goals
- Handle and display name editable; every screen reads them (no hard-coded "@GoViralAI").
- Topics steer the Scout: **prefer** (on-topic trends rank first) or **only** (off-topic trends dropped).
- A per-channel closing call to action, spoken and shown on screen as the last beat of every script;
  `{channel}` is replaced with the display name.

## Non-goals
Multiple users/tenants, billing, a first-run wizard, per-channel API keys. Autopilot stays off.

## Anti-goals
- Renaming must never weaken the channel identity guard: publishing still matches the verified YouTube
  channel ID, not the name.
- Topic matching must not add an LLM call per trend.

## Approaches considered (topic matching)
1. Keyword match on title/summary: free, but misses paraphrase and Tamil/English mixes.
2. A separate LLM relevance call per trend: accurate, doubles screening cost.
3. **Chosen:** the existing per-trend safety call also returns which of the channel's topics the trend is
   about. Same number of calls, semantic matching. Keyword hits short-circuit to "unsafe" before any call, as
   today.

## Design
- DB: `channels.closing_cta text not null default ''`, `channels.topics_only boolean not null default false`.
  Topics reuse `niche_keywords` (labelled "Topics" in the UI). Handle: `@` + 3–30 of `[A-Za-z0-9._-]`, unique.
- Scout: screens in viral-score order. Prefer: stops at 10 safe on-topic, else fills with safe off-topic ones
  after the on-topic ones. Only: keeps on-topic only. With no topics, behaviour is unchanged.
  `TrendCandidate.matchedTopics: string[]`.
- Writer: `finalize` appends the CTA beat `{voiceLine, onScreenText: cta, visualPrompt: end card}`, counted
  in the duration estimate; the prompt tells the Writer not to write its own sign-off.
- Prompts drop "Tamil" where the channel's language decides it.

## Calls I made (correct me)
- Seed default CTA for @GoViralAI (new installs): "உங்களுக்கும் இப்படி நடந்திருக்கா? கமெண்ட்ல சொல்லுங்க. {channel}-ஐ சப்ஸ்க்ரைப் பண்ணுங்க!"
- An existing database keeps an empty CTA until it's set on the Channels page.
