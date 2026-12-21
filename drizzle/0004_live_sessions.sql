CREATE TABLE `live_jams` (
	`owner` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`expires` integer NOT NULL,
	`version` integer NOT NULL,
	`catalog` text NOT NULL,
	`session` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jam_invite` ON `live_jams` (`code`);--> statement-breakpoint
CREATE INDEX `jam_expiry` ON `live_jams` (`expires`);--> statement-breakpoint
ALTER TABLE `player_devices` ADD `watched` integer DEFAULT 0 NOT NULL;