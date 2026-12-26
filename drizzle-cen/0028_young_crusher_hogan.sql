CREATE TABLE `organizer_accounts` (
	`account_id` text PRIMARY KEY NOT NULL,
	`organizer_id` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organizers` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text,
	`primary_account_id` text,
	`status` text,
	`merged_into` integer
);
--> statement-breakpoint
CREATE TABLE `tournament_helpers` (
	`id` text PRIMARY KEY NOT NULL,
	`tournament_id` text NOT NULL,
	`organizer_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tournament_helpers_organizer_idx` ON `tournament_helpers` (`organizer_id`);--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `tournament_id` text;