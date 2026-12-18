ALTER TABLE "bills" ADD COLUMN "set_aside_before_account_id" uuid;--> statement-breakpoint
ALTER TABLE "debts" ADD COLUMN "set_aside_before_account_id" uuid;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "set_aside_before_account_id" uuid;--> statement-breakpoint
ALTER TABLE "installments" ADD COLUMN "set_aside_before_account_id" uuid;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_set_aside_before_account_id_accounts_id_fk" FOREIGN KEY ("set_aside_before_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debts" ADD CONSTRAINT "debts_set_aside_before_account_id_accounts_id_fk" FOREIGN KEY ("set_aside_before_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_set_aside_before_account_id_accounts_id_fk" FOREIGN KEY ("set_aside_before_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installments" ADD CONSTRAINT "installments_set_aside_before_account_id_accounts_id_fk" FOREIGN KEY ("set_aside_before_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;