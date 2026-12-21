ALTER TABLE "pending_imports" ADD COLUMN "summary_title" text;--> statement-breakpoint
ALTER TABLE "pending_imports" ADD COLUMN "summary_detail" text;--> statement-breakpoint
ALTER TABLE "pending_imports" ADD CONSTRAINT "pending_imports_summary_title" CHECK ("pending_imports"."summary_title" is null or length("pending_imports"."summary_title") <= 60);--> statement-breakpoint
ALTER TABLE "pending_imports" ADD CONSTRAINT "pending_imports_summary_detail" CHECK ("pending_imports"."summary_detail" is null or length("pending_imports"."summary_detail") <= 80);