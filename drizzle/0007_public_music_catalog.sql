ALTER TABLE `music` ADD `catalog_code` text;--> statement-breakpoint
CREATE INDEX `music_catalog` ON `music` (`owner`,`catalog_code`);