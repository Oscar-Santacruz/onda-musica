CREATE TABLE `collection` (
	`owner` text PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	`data` text DEFAULT '{"favs":[],"lists":[]}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `music` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`object_key` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`album` text NOT NULL,
	`duration` real NOT NULL,
	`size` integer NOT NULL,
	`added` integer NOT NULL,
	`artwork` text,
	`revision` text NOT NULL,
	PRIMARY KEY(`owner`, `id`)
);
--> statement-breakpoint
CREATE INDEX `music_recent` ON `music` (`owner`,`added`);