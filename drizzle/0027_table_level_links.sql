-- Table-level links (owner's rule, 2026-12-24): every foreign key is written
-- as its own FOREIGN KEY clause, never on the column, because the Cloudflare
-- dashboard's schema diagram draws a line only for that form.
-- Restated here: colleges.school_id and tournament_participants.registered_by_user_id.
-- A table can only be rebuilt together with every table that points at it,
-- so their children are rebuilt with them. No column, row, index or rule
-- changes. Generated from the live schema and checked to keep every column
-- and link.

CREATE TABLE `colleges_new` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `country` text,
  `alpha_two_code` text,
  `state_province` text,
  `primary_domain` text,
  `domains` text,
  `web_pages` text,
  `created_at` integer NOT NULL,
  `school_id` integer,
  FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`)
);
CREATE TABLE `collegiate_registrations_new` (
	`id` text PRIMARY KEY NOT NULL,
	`membership_id` text NOT NULL,
	`college_id` text,
	`user_type` text,
	`school_email` text,
	`graduation_date` text,
	`referrer` text,
	`circumstances` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL, `domain_matched` integer,
	FOREIGN KEY (`membership_id`) REFERENCES `program_memberships`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`college_id`) REFERENCES `colleges_new`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE `teams_new` (
	`id` text PRIMARY KEY NOT NULL,
	`program_id` text NOT NULL,
	`game_id` text,
	`college_id` text,
	`name` text NOT NULL,
	`tag` text,
	`description` text,
	`region` text,
	`timezone` text,
	`discord_invite_url` text,
	`created_by_user_id` text,
	`disbanded_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL, `logo_url` text, `color` text,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`) REFERENCES `colleges_new`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `team_listings_new` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`created_by_user_id` text,
	`program_id` text NOT NULL,
	`game_id` text,
	`status` text DEFAULT 'open' NOT NULL,
	`positions` text,
	`skill_min` integer,
	`skill_max` integer,
	`slots_open` integer,
	`availability` text,
	`timezone` text,
	`region` text,
	`description` text,
	`contact_url` text,
	`expires_at` integer,
	`bumped_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE `lfg_connections_new` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text,
	`profile_id` text,
	`team_id` text NOT NULL,
	`user_id` text NOT NULL,
	`direction` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`message` text,
	`responded_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `team_listings_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`profile_id`) REFERENCES `lfg_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE `match_time_reports_new` (
	`id` text PRIMARY KEY NOT NULL,
	`match_key` text NOT NULL,
	`revision` integer NOT NULL,
	`scheduled_at` integer NOT NULL,
	`source_url` text NOT NULL,
	`team_id` text,
	`submitted_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`submitted_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `team_delete_requests_new` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`requested_by_user_id` text,
	`reason` text,
	`status` text DEFAULT 'open' NOT NULL,
	`expires_at` integer,
	`resolved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `team_delete_votes_new` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`user_id` text NOT NULL,
	`decision` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `team_delete_requests_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE `team_invites_new` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`token` text NOT NULL,
	`kind` text DEFAULT 'link' NOT NULL,
	`role` text DEFAULT 'player' NOT NULL,
	`note` text,
	`created_by_user_id` text,
	`max_uses` integer,
	`use_count` integer DEFAULT 0 NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `team_members_new` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'player' NOT NULL,
	`position` text,
	`status` text DEFAULT 'active' NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer, `sort_order` integer, `skill_rating` integer, `skill_rating_by` text, `skill_rating_at` integer,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE `team_provider_links_new` (
	`external_team_id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`linked_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `tournament_participants_new` (
  `id` text PRIMARY KEY NOT NULL,
  `tournament_id` text NOT NULL,
  `team_id` text,
  `user_id` text,
  `seed` integer,
  `checked_in_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `registered_by_user_id` text,
  `withdrawn_at` integer,
  `challonge_participant_id` text,
  FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`team_id`) REFERENCES `teams_new`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "tournament_participants_team_xor_user" CHECK(("team_id" IS NOT NULL) <> ("user_id" IS NOT NULL)),
  FOREIGN KEY (`registered_by_user_id`) REFERENCES `user`(`id`)
);
INSERT INTO `colleges_new` (`id`, `name`, `country`, `alpha_two_code`, `state_province`, `primary_domain`, `domains`, `web_pages`, `created_at`, `school_id`) SELECT `id`, `name`, `country`, `alpha_two_code`, `state_province`, `primary_domain`, `domains`, `web_pages`, `created_at`, `school_id` FROM `colleges`;
INSERT INTO `collegiate_registrations_new` (`id`, `membership_id`, `college_id`, `user_type`, `school_email`, `graduation_date`, `referrer`, `circumstances`, `created_at`, `updated_at`, `domain_matched`) SELECT `id`, `membership_id`, `college_id`, `user_type`, `school_email`, `graduation_date`, `referrer`, `circumstances`, `created_at`, `updated_at`, `domain_matched` FROM `collegiate_registrations`;
INSERT INTO `teams_new` (`id`, `program_id`, `game_id`, `college_id`, `name`, `tag`, `description`, `region`, `timezone`, `discord_invite_url`, `created_by_user_id`, `disbanded_at`, `created_at`, `updated_at`, `logo_url`, `color`) SELECT `id`, `program_id`, `game_id`, `college_id`, `name`, `tag`, `description`, `region`, `timezone`, `discord_invite_url`, `created_by_user_id`, `disbanded_at`, `created_at`, `updated_at`, `logo_url`, `color` FROM `teams`;
INSERT INTO `team_listings_new` (`id`, `team_id`, `created_by_user_id`, `program_id`, `game_id`, `status`, `positions`, `skill_min`, `skill_max`, `slots_open`, `availability`, `timezone`, `region`, `description`, `contact_url`, `expires_at`, `bumped_at`, `created_at`, `updated_at`) SELECT `id`, `team_id`, `created_by_user_id`, `program_id`, `game_id`, `status`, `positions`, `skill_min`, `skill_max`, `slots_open`, `availability`, `timezone`, `region`, `description`, `contact_url`, `expires_at`, `bumped_at`, `created_at`, `updated_at` FROM `team_listings`;
INSERT INTO `lfg_connections_new` (`id`, `listing_id`, `profile_id`, `team_id`, `user_id`, `direction`, `status`, `message`, `responded_at`, `created_at`, `updated_at`) SELECT `id`, `listing_id`, `profile_id`, `team_id`, `user_id`, `direction`, `status`, `message`, `responded_at`, `created_at`, `updated_at` FROM `lfg_connections`;
INSERT INTO `match_time_reports_new` (`id`, `match_key`, `revision`, `scheduled_at`, `source_url`, `team_id`, `submitted_by`, `created_at`) SELECT `id`, `match_key`, `revision`, `scheduled_at`, `source_url`, `team_id`, `submitted_by`, `created_at` FROM `match_time_reports`;
INSERT INTO `team_delete_requests_new` (`id`, `team_id`, `requested_by_user_id`, `reason`, `status`, `expires_at`, `resolved_at`, `created_at`, `updated_at`) SELECT `id`, `team_id`, `requested_by_user_id`, `reason`, `status`, `expires_at`, `resolved_at`, `created_at`, `updated_at` FROM `team_delete_requests`;
INSERT INTO `team_delete_votes_new` (`id`, `request_id`, `user_id`, `decision`, `created_at`) SELECT `id`, `request_id`, `user_id`, `decision`, `created_at` FROM `team_delete_votes`;
INSERT INTO `team_invites_new` (`id`, `team_id`, `token`, `kind`, `role`, `note`, `created_by_user_id`, `max_uses`, `use_count`, `expires_at`, `revoked_at`, `created_at`, `updated_at`) SELECT `id`, `team_id`, `token`, `kind`, `role`, `note`, `created_by_user_id`, `max_uses`, `use_count`, `expires_at`, `revoked_at`, `created_at`, `updated_at` FROM `team_invites`;
INSERT INTO `team_members_new` (`id`, `team_id`, `user_id`, `role`, `position`, `status`, `joined_at`, `left_at`, `sort_order`, `skill_rating`, `skill_rating_by`, `skill_rating_at`) SELECT `id`, `team_id`, `user_id`, `role`, `position`, `status`, `joined_at`, `left_at`, `sort_order`, `skill_rating`, `skill_rating_by`, `skill_rating_at` FROM `team_members`;
INSERT INTO `team_provider_links_new` (`external_team_id`, `team_id`, `linked_by`, `created_at`) SELECT `external_team_id`, `team_id`, `linked_by`, `created_at` FROM `team_provider_links`;
INSERT INTO `tournament_participants_new` (`id`, `tournament_id`, `team_id`, `user_id`, `seed`, `checked_in_at`, `created_at`, `updated_at`, `registered_by_user_id`, `withdrawn_at`, `challonge_participant_id`) SELECT `id`, `tournament_id`, `team_id`, `user_id`, `seed`, `checked_in_at`, `created_at`, `updated_at`, `registered_by_user_id`, `withdrawn_at`, `challonge_participant_id` FROM `tournament_participants`;
DROP TABLE `tournament_participants`;
DROP TABLE `team_provider_links`;
DROP TABLE `team_members`;
DROP TABLE `team_invites`;
DROP TABLE `team_delete_votes`;
DROP TABLE `team_delete_requests`;
DROP TABLE `match_time_reports`;
DROP TABLE `lfg_connections`;
DROP TABLE `team_listings`;
DROP TABLE `teams`;
DROP TABLE `collegiate_registrations`;
DROP TABLE `colleges`;
ALTER TABLE `colleges_new` RENAME TO `colleges`;
ALTER TABLE `collegiate_registrations_new` RENAME TO `collegiate_registrations`;
ALTER TABLE `teams_new` RENAME TO `teams`;
ALTER TABLE `team_listings_new` RENAME TO `team_listings`;
ALTER TABLE `lfg_connections_new` RENAME TO `lfg_connections`;
ALTER TABLE `match_time_reports_new` RENAME TO `match_time_reports`;
ALTER TABLE `team_delete_requests_new` RENAME TO `team_delete_requests`;
ALTER TABLE `team_delete_votes_new` RENAME TO `team_delete_votes`;
ALTER TABLE `team_invites_new` RENAME TO `team_invites`;
ALTER TABLE `team_members_new` RENAME TO `team_members`;
ALTER TABLE `team_provider_links_new` RENAME TO `team_provider_links`;
ALTER TABLE `tournament_participants_new` RENAME TO `tournament_participants`;
CREATE UNIQUE INDEX `colleges_primary_domain_unique` ON `colleges` (`primary_domain`);
CREATE UNIQUE INDEX `colleges_school_unique` ON `colleges` (`school_id`);
CREATE UNIQUE INDEX `collegiate_registrations_membership_id_unique` ON `collegiate_registrations` (`membership_id`);
CREATE INDEX `collegiate_registrations_school_email_idx` ON `collegiate_registrations` (`school_email`);
CREATE INDEX `collegiate_registrations_college_id_idx` ON `collegiate_registrations` (`college_id`);
CREATE INDEX `teams_program_id_idx` ON `teams` (`program_id`);
CREATE INDEX `teams_college_id_idx` ON `teams` (`college_id`);
CREATE INDEX `team_listings_team_id_idx` ON `team_listings` (`team_id`);
CREATE INDEX `team_listings_program_status_idx` ON `team_listings` (`program_id`,`status`);
CREATE INDEX `lfg_connections_team_status_idx` ON `lfg_connections` (`team_id`,`status`);
CREATE INDEX `lfg_connections_user_status_idx` ON `lfg_connections` (`user_id`,`status`);
CREATE UNIQUE INDEX `lfg_connections_listing_user_unique` ON `lfg_connections` (`listing_id`,`user_id`);
CREATE UNIQUE INDEX `match_time_reports_revision_unique` ON `match_time_reports` (`match_key`,`revision`);
CREATE INDEX `team_delete_requests_team_id_idx` ON `team_delete_requests` (`team_id`);
CREATE INDEX `team_delete_votes_request_id_idx` ON `team_delete_votes` (`request_id`);
CREATE UNIQUE INDEX `team_delete_votes_request_user_unique` ON `team_delete_votes` (`request_id`,`user_id`);
CREATE UNIQUE INDEX `team_invites_token_unique` ON `team_invites` (`token`);
CREATE INDEX `team_invites_team_id_idx` ON `team_invites` (`team_id`);
CREATE INDEX `team_members_team_id_idx` ON `team_members` (`team_id`);
CREATE INDEX `team_members_user_id_idx` ON `team_members` (`user_id`);
CREATE UNIQUE INDEX `team_members_team_user_unique` ON `team_members` (`team_id`,`user_id`);
CREATE INDEX `team_provider_links_team_idx` ON `team_provider_links` (`team_id`);
CREATE INDEX `tournament_participants_tournament_id_idx` ON `tournament_participants` (`tournament_id`);
CREATE UNIQUE INDEX `tournament_participants_tournament_team_unique` ON `tournament_participants` (`tournament_id`,`team_id`);
CREATE UNIQUE INDEX `tournament_participants_tournament_user_unique` ON `tournament_participants` (`tournament_id`,`user_id`);
