CREATE TABLE `attendance_settings` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`workspace_id` varchar(36) NOT NULL,
	`minimum_present_minutes` int NOT NULL DEFAULT 480,
	`minimum_half_day_minutes` int NOT NULL DEFAULT 240,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `attendance_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_settings_workspace_unique` UNIQUE(`workspace_id`)
);
--> statement-breakpoint
ALTER TABLE `attendance_settings` ADD CONSTRAINT `attendance_settings_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;