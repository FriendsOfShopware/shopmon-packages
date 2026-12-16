CREATE TABLE `checksum_failures` (
	`key` text PRIMARY KEY NOT NULL,
	`etag` text NOT NULL,
	`validator` integer NOT NULL,
	`reason` text NOT NULL,
	`failed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `download_jobs` (
	`name` text NOT NULL,
	`version` text NOT NULL,
	`claim_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`rejected_sources` text DEFAULT '[]' NOT NULL,
	`reset_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`name`, `version`)
);
--> statement-breakpoint
CREATE INDEX `download_jobs_claim_idx` ON `download_jobs` (`claim_id`);