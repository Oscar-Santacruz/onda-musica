CREATE TABLE `music_import` (
	`owner` text PRIMARY KEY NOT NULL,
	`digest` text,
	`expires` integer DEFAULT 0 NOT NULL,
	`lease` text,
	`lease_until` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `music_import_grant` ON `music_import` (`digest`);--> statement-breakpoint
CREATE TABLE `music_reports` (
	`share_id` text NOT NULL,
	`reporter` text NOT NULL,
	`reason` text NOT NULL,
	`reported` integer NOT NULL,
	PRIMARY KEY(`share_id`, `reporter`)
);
--> statement-breakpoint
ALTER TABLE `music` ADD `share_id` text;--> statement-breakpoint
ALTER TABLE `music` ADD `shared_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `music_share` ON `music` (`share_id`);--> statement-breakpoint
CREATE INDEX `music_feed` ON `music` (`shared_at`,`share_id`);