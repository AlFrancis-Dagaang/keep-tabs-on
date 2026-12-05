CREATE TABLE "transaction_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"name" text NOT NULL,
	"amount" bigint NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "transaction_items_amount" CHECK ("transaction_items"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "transaction_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transaction_items_transaction_id" ON "transaction_items" USING btree ("transaction_id");--> statement-breakpoint
CREATE POLICY "own rows" ON "transaction_items" AS PERMISSIVE FOR ALL TO public USING ("transaction_items"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid) WITH CHECK ("transaction_items"."user_id" = (current_setting('request.jwt.claims', true)::json->>'sub')::uuid);