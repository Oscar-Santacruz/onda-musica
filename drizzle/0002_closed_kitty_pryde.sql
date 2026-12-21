CREATE TABLE `player_devices` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`secret` text NOT NULL,
	`label` text NOT NULL,
	`updated` integer NOT NULL,
	`state` text NOT NULL,
	`pending` text,
	`sent` integer DEFAULT 0 NOT NULL,
	`command_id` text,
	`ack` text,
	`result` text,
	PRIMARY KEY(`owner`, `id`)
);
--> statement-breakpoint
CREATE INDEX `player_online` ON `player_devices` (`owner`,`updated`);