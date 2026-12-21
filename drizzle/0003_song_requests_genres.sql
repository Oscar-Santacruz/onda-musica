CREATE TABLE `song_requests` (
	`song_key` text NOT NULL,
	`voter` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`song_key`, `voter`)
);
--> statement-breakpoint
CREATE INDEX `requests_voter` ON `song_requests` (`voter`,`created`);--> statement-breakpoint
ALTER TABLE `music` ADD `genre` text DEFAULT '' NOT NULL;