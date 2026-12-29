CREATE TABLE `attendance_logs` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`attendance_id` varchar(36) NOT NULL,
	`type` enum('IN','OUT') NOT NULL,
	`timestamp` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `attendance_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `attendance` ADD CONSTRAINT `user_workspace_date_unique` UNIQUE(`user_id`,`workspace_id`,`date`);--> statement-breakpoint
ALTER TABLE `attendance` DROP INDEX `attendance_user_workspace_date_unique`;--> statement-breakpoint
ALTER TABLE `attendance` DROP FOREIGN KEY `attendance_marked_by_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `attendance` MODIFY COLUMN `date` date NOT NULL;--> statement-breakpoint
ALTER TABLE `attendance` MODIFY COLUMN `status` enum('PRESENT','LATE','ABSENT','HALF_DAY','ON_LEAVE','SYSTEM_CLOSED') NOT NULL DEFAULT 'ABSENT';--> statement-breakpoint
ALTER TABLE `attendance` ADD `check_in_time` timestamp;--> statement-breakpoint
ALTER TABLE `attendance` ADD `check_out_time` timestamp;--> statement-breakpoint
ALTER TABLE `attendance` ADD `total_minutes` int DEFAULT 0;--> statement-breakpoint
ALTER TABLE `attendance` ADD `is_system_generated` boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE `attendance_logs` ADD CONSTRAINT `attendance_logs_attendance_id_attendance_id_fk` FOREIGN KEY (`attendance_id`) REFERENCES `attendance`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance` DROP COLUMN `marked_by_id`;