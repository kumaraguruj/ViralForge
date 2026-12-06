import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const runStatus = pgEnum("run_status", [
  "scouting",
  "awaiting_pick",
  "drafting",
  "awaiting_gate_a",
  "producing",
  "awaiting_gate_b",
  "publishing",
  "done",
  "failed",
  "blocked",
  "rejected",
]);

export const channels = pgTable("channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  handle: text("handle").notNull().unique(),
  displayName: text("display_name").notNull(),
  youtubeChannelId: text("youtube_channel_id"),
  composioConnectedAccountId: text("composio_connected_account_id"),
  language: text("language", { enum: ["ta", "en"] }).notNull(),
  regionCode: text("region_code").notNull().default("IN"),
  nicheKeywords: text("niche_keywords").array().notNull().default(sql`'{}'::text[]`),
  tonePresets: text("tone_presets").array().notNull(),
  bannedTopics: text("banned_topics").array().notNull(),
  voiceId: text("voice_id"),
  allowTanglish: boolean("allow_tanglish").notNull().default(false),
  /** Spoken and shown as the last beat of every script; `{channel}` becomes the display name. */
  closingCta: text("closing_cta").notNull().default(""),
  /** When true the Scout keeps only trends about the channel's topics (nicheKeywords); otherwise it prefers them. */
  topicsOnly: boolean("topics_only").notNull().default(false),
  /** Start runs automatically on these days (0 = Sunday) at these "HH:MM" times, in the channel's time zone. */
  scheduleEnabled: boolean("schedule_enabled").notNull().default(false),
  scheduleDays: integer("schedule_days").array().notNull().default(sql`'{1,2,3,4,5}'::integer[]`),
  scheduleTimes: text("schedule_times").array().notNull().default(sql`'{}'::text[]`),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  /** What the last scheduled start did: started a run, or skipped because one was still waiting for you. */
  scheduleLast: jsonb("schedule_last").$type<{ at: string; outcome: "started" | "skipped"; runId?: string; reason?: string }>(),
  autopilot: boolean("autopilot").notNull().default(false),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
});

export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    status: runStatus("status").notNull(),
    selectedCandidateId: text("selected_candidate_id"),
    approvedDraftId: text("approved_draft_id"),
    error: text("error"),
    /** Who started it: you ("manual") or the channel's schedule ("schedule"). */
    trigger: text("trigger").$type<"manual" | "schedule">().notNull().default("manual"),
    ...timestamps,
  },
  (t) => [index("runs_channel_created_idx").on(t.channelId, t.createdAt.desc())],
);

const runRef = () =>
  uuid("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" });

export const trendCandidates = pgTable(
  "trend_candidates",
  {
    id: text("id").notNull(),
    runId: runRef(),
    source: text("source").notNull(),
    sourceUrl: text("source_url").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    metrics: jsonb("metrics").notNull(),
    velocity: real("velocity").notNull(),
    engagementRate: real("engagement_rate").notNull(),
    crossSourceCount: integer("cross_source_count").notNull(),
    viralScore: real("viral_score").notNull(),
    safetyFlags: text("safety_flags").array().notNull(),
    factCheck: jsonb("fact_check").notNull(),
    matchedTopics: text("matched_topics").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("trend_candidates_run_id_uq").on(t.runId, t.id),
    index("trend_candidates_run_score_idx").on(t.runId, t.viralScore.desc()),
  ],
);

export const drafts = pgTable(
  "drafts",
  {
    id: text("id").primaryKey(),
    runId: runRef(),
    angle: text("angle").notNull(),
    currentVersion: integer("current_version").notNull().default(1),
    content: jsonb("content").notNull(),
    ...timestamps,
  },
  (t) => [index("drafts_run_idx").on(t.runId)],
);

export const draftVersions = pgTable(
  "draft_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: text("draft_id")
      .notNull()
      .references(() => drafts.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    reason: text("reason", { enum: ["generated", "edit", "rewrite", "regenerate"] }).notNull(),
    feedback: text("feedback"),
    content: jsonb("content").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("draft_versions_draft_version_uq").on(t.draftId, t.version)],
);

export const approvals = pgTable(
  "approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: runRef(),
    gate: text("gate", { enum: ["pick", "A", "B"] }).notNull(),
    decision: jsonb("decision").notNull(),
    ...timestamps,
  },
  (t) => [index("approvals_run_idx").on(t.runId)],
);

export const renderJobs = pgTable("render_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: runRef(),
  renderHash: text("render_hash").notNull().unique(),
  status: text("status", { enum: ["queued", "rendering", "done", "failed"] }).notNull(),
  progress: real("progress").notNull().default(0),
  videoPath: text("video_path"),
  thumbnailPath: text("thumbnail_path"),
  error: text("error"),
  ...timestamps,
});

export const assets = pgTable("assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => runs.id, { onDelete: "cascade" }),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["voiceover", "video", "thumbnail", "music", "sfx", "background"] }).notNull(),
  path: text("path").notNull(),
  meta: jsonb("meta"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
});

export const uploads = pgTable("uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: runRef(),
  channelId: uuid("channel_id")
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status", { enum: ["pending", "uploaded", "failed"] }).notNull(),
  videoId: text("video_id"),
  url: text("url"),
  privacyStatus: text("privacy_status"),
  publishAt: timestamp("publish_at", { withTimezone: true }),
  result: jsonb("result"),
  ...timestamps,
});

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    argsHash: text("args_hash").notNull(),
    connectedAccountId: text("connected_account_id"),
    attempt: integer("attempt").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 }).notNull().default("0"),
    status: text("status", { enum: ["ok", "error"] }).notNull(),
    error: text("error"),
    ...timestamps,
  },
  (t) => [index("tool_calls_run_idx").on(t.runId), index("tool_calls_created_idx").on(t.createdAt.desc())],
);

export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "cascade" }),
    node: text("node").notNull(),
    agent: text("agent"),
    kind: text("kind", { enum: ["start", "progress", "end", "tool", "error", "gate"] }).notNull(),
    message: text("message").notNull(),
    latencyMs: integer("latency_ms"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 }),
    detail: jsonb("detail"),
    ...timestamps,
  },
  (t) => [index("activity_created_idx").on(t.createdAt.desc()), index("activity_run_created_idx").on(t.runId, t.createdAt)],
);

export const quotaUsage = pgTable(
  "quota_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    quotaDay: date("quota_day").notNull(),
    unitsUsed: integer("units_used").notNull().default(0),
    /** videos.insert has its own daily bucket (100 calls/day by default, as of 2026-11). */
    uploadsUsed: integer("uploads_used").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("quota_usage_channel_day_uq").on(t.channelId, t.quotaDay)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  ...timestamps,
});

export type ChannelRow = typeof channels.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type RunStatus = (typeof runStatus.enumValues)[number];
