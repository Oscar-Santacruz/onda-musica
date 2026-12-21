ALTER TABLE `music` ADD `listen_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `music_listen_code` ON `music` (`listen_code`);