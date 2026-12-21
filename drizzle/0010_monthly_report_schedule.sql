CREATE TABLE `monthly_report_schedule` (
	`user_id` text NOT NULL,
	`client_key` text NOT NULL,
	`recipient` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`monitor_ids` text NOT NULL,
	`revision` text NOT NULL,
	`start_month` text NOT NULL,
	`last_period` text,
	`last_status` text,
	PRIMARY KEY(`user_id`, `client_key`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
