ALTER TABLE "channels" ADD COLUMN "closing_cta" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "topics_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trend_candidates" ADD COLUMN "matched_topics" text[] DEFAULT '{}'::text[] NOT NULL;