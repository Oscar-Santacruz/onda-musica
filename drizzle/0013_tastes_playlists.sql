CREATE TABLE `music_tastes` (
	`owner` text PRIMARY KEY NOT NULL,
	`genres` text DEFAULT '[]' NOT NULL,
	`learning` integer DEFAULT 1 NOT NULL,
	`since` integer DEFAULT 0 NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `collection` ADD `playlists_indexed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `music` ADD `year` integer;--> statement-breakpoint
ALTER TABLE `music` ADD `bpm` integer;--> statement-breakpoint
ALTER TABLE `playlist_links` ADD `listed` integer DEFAULT 0 NOT NULL;