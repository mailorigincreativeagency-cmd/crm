ALTER TABLE `activity_logs` MODIFY COLUMN `action` varchar(50) NOT NULL;--> statement-breakpoint
ALTER TABLE `activity_logs` ADD `action_title` varchar(500) NOT NULL;--> statement-breakpoint
CREATE INDEX `activity_action_idx` ON `activity_logs` (`action`);