CREATE TABLE `linked_rulebooks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text,
	`body` text,
	`pictures` integer DEFAULT 0 NOT NULL,
	`fingerprint` text,
	`etag` text,
	`changed_at` integer,
	`read_at` integer,
	`checked_at` integer,
	`last_error` text,
	`lease_until` integer,
	`created_at` integer NOT NULL
);
