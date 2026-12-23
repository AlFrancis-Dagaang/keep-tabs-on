CREATE TABLE "bot_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bot_drafts_kind" CHECK ("bot_drafts"."kind" in ('log', 'edit', 'remove', 'pending')),
	CONSTRAINT "bot_drafts_status" CHECK ("bot_drafts"."status" in ('open', 'done', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "bot_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "bot_drafts_user_status" ON "bot_drafts" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE POLICY "own rows" ON "bot_drafts" AS PERMISSIVE FOR ALL TO public USING ("bot_drafts"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid) WITH CHECK ("bot_drafts"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid);