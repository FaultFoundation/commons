ALTER TABLE `ext_matches` ADD `forfeit` integer;--> statement-breakpoint
ALTER TABLE `ext_matches` ADD `prereq_losers` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `wins` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `losses` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `draws` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `game_wins` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `game_losses` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `forfeits` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `forfeit_wins` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `no_shows` integer;--> statement-breakpoint
ALTER TABLE `ext_standings` ADD `byes` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `refreshed_at` integer;--> statement-breakpoint
ALTER TABLE `ext_tournaments` ADD `refresh_attempted_at` integer;