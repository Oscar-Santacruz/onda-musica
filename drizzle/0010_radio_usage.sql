CREATE TABLE `radio_usage` (
	`owner` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`attempts` integer NOT NULL,
	`last_request` integer NOT NULL
);
