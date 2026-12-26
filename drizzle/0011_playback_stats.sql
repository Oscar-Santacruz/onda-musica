CREATE TABLE `playback` (
	`listener` text NOT NULL,
	`play` text NOT NULL,
	`code` text NOT NULL,
	`started` integer NOT NULL,
	`day` text NOT NULL,
	`hour` integer NOT NULL,
	`member` integer NOT NULL,
	`context` text NOT NULL,
	`device` text NOT NULL,
	`via` text NOT NULL,
	`seconds` integer NOT NULL,
	`qualified` integer NOT NULL,
	`complete` integer NOT NULL,
	`closed` integer NOT NULL,
	`errors` integer NOT NULL,
	`stalls` integer NOT NULL,
	`seeks` integer NOT NULL,
	`pauses` integer NOT NULL,
	`delay` integer NOT NULL,
	PRIMARY KEY(`listener`, `play`)
);
--> statement-breakpoint
CREATE INDEX `play_day` ON `playback` (`day`);--> statement-breakpoint
CREATE INDEX `play_audience` ON `playback` (`listener`,`started`);--> statement-breakpoint
CREATE INDEX `play_track` ON `playback` (`code`,`day`);--> statement-breakpoint
CREATE TABLE `playback_totals` (
	`code` text PRIMARY KEY NOT NULL,
	`plays` integer NOT NULL,
	`seconds` integer NOT NULL
);
