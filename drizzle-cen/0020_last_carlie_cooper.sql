CREATE TABLE `circuit_stops` (
	`circuit_id` text NOT NULL,
	`source` text NOT NULL,
	`source_tournament_id` text NOT NULL,
	PRIMARY KEY(`circuit_id`, `source`, `source_tournament_id`)
);
--> statement-breakpoint
CREATE TABLE `league_aliases` (
	`alias` text PRIMARY KEY NOT NULL,
	`league_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `league_tournaments` (
	`source` text NOT NULL,
	`source_tournament_id` text NOT NULL,
	`league_id` text,
	`season` text,
	`season_key` text,
	`flag` text NOT NULL,
	PRIMARY KEY(`source`, `source_tournament_id`)
);
--> statement-breakpoint
CREATE TABLE `leagues` (
	`id` text PRIMARY KEY NOT NULL,
	`tag` text NOT NULL,
	`name` text,
	`status` text NOT NULL,
	`merged_into` text
);
