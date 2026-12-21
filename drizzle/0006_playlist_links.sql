CREATE TABLE `playlist_links` (
	`owner` text NOT NULL,
	`list_id` text NOT NULL,
	`code` text NOT NULL,
	PRIMARY KEY(`owner`, `list_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlist_links_code` ON `playlist_links` (`code`);