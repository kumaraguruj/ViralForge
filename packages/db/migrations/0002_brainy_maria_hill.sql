ALTER TABLE "activity" ADD COLUMN "agent" text;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "detail" jsonb;--> statement-breakpoint
CREATE INDEX "activity_run_created_idx" ON "activity" USING btree ("run_id","created_at");