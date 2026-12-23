CREATE TABLE `ext_organizers` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`source_organizer_id` text NOT NULL,
	`name` text,
	`url` text,
	`logo_url` text,
	`banner_url` text,
	`description` text,
	`links_json` text,
	`updated_at` integer NOT NULL
);
