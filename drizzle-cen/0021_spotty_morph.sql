ALTER TABLE `ext_events` ADD `entry_fee` real;--> statement-breakpoint
ALTER TABLE `ext_events` ADD `team_size_min` integer;--> statement-breakpoint
ALTER TABLE `ext_events` ADD `team_size_max` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `is_online` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `venue_name` text;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `venue_address` text;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `registration_opens_at` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `checkin_starts_at` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `entrant_cap` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `entry_fee` real;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `currency` text;