-- Mails a person can stop, and the marks that keep a mail from going out twice
-- (config/mail-lists.ts, lib/billing/pass-mails.ts). Additive.
ALTER TABLE "notification_preferences" ADD COLUMN "mail_off" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "session_mail_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "pass_ending_mail_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plan_reservations" ADD COLUMN "told_open_at" timestamp with time zone;
