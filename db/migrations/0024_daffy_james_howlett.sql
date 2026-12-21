CREATE TABLE "ingest_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"new_count" integer DEFAULT 0 NOT NULL,
	"already_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"read_count" integer DEFAULT 0 NOT NULL,
	"total" integer,
	"error" text,
	CONSTRAINT "ingest_runs_kind" CHECK ("ingest_runs"."kind" in ('nightly', 'backfill'))
);
--> statement-breakpoint
ALTER TABLE "ingest_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "ingest_runs_user_at" ON "ingest_runs" USING btree ("user_id","at");--> statement-breakpoint
CREATE POLICY "own rows" ON "ingest_runs" AS PERMISSIVE FOR ALL TO public USING ("ingest_runs"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid) WITH CHECK ("ingest_runs"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid);