CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"feature" text NOT NULL,
	"generation_id" text
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pending_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text,
	"account_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"direction" text NOT NULL,
	"date" date NOT NULL,
	"reference" text,
	"original_text" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_imports_user_id_external_id_unique" UNIQUE("user_id","external_id"),
	CONSTRAINT "pending_imports_amount" CHECK ("pending_imports"."amount" > 0),
	CONSTRAINT "pending_imports_source" CHECK ("pending_imports"."source" in ('paste', 'gmail')),
	CONSTRAINT "pending_imports_direction" CHECK ("pending_imports"."direction" in ('in', 'out')),
	CONSTRAINT "pending_imports_status" CHECK ("pending_imports"."status" in ('pending', 'confirmed', 'skipped')),
	CONSTRAINT "pending_imports_text" CHECK (length("pending_imports"."original_text") <= 4000)
);
--> statement-breakpoint
ALTER TABLE "pending_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pending_imports" ADD CONSTRAINT "pending_imports_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_imports" ADD CONSTRAINT "pending_imports_entry_id_transactions_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_imports_user_status" ON "pending_imports" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE POLICY "own rows" ON "ai_usage" AS PERMISSIVE FOR ALL TO public USING ("ai_usage"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid) WITH CHECK ("ai_usage"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid);--> statement-breakpoint
CREATE POLICY "own rows" ON "pending_imports" AS PERMISSIVE FOR ALL TO public USING ("pending_imports"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid) WITH CHECK ("pending_imports"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid);