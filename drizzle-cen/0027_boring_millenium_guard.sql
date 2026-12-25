CREATE TABLE `ext_rulebooks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`body` text
);
--> statement-breakpoint
CREATE TABLE `ext_tournament_rulebooks` (
	`id` text PRIMARY KEY NOT NULL,
	`tournament_id` text NOT NULL,
	`rulebook_id` text NOT NULL
);
