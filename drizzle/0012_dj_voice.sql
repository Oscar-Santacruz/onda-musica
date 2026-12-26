CREATE TABLE `voice_usage` (
	`owner` text NOT NULL,
	`action` text NOT NULL,
	`day` text NOT NULL,
	`attempts` integer NOT NULL,
	`last_request` integer NOT NULL,
	PRIMARY KEY(`owner`, `action`)
);
