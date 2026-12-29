CREATE TABLE `reimbursement_attachments` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`reimbursement_id` varchar(36) NOT NULL,
	`uploaded_by_id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`storage_key` varchar(1000) NOT NULL,
	`url` varchar(1500),
	`mime_type` varchar(100) NOT NULL,
	`size_bytes` int NOT NULL,
	`attachment_type` enum('RECEIPT','INVOICE','PAYMENT_PROOF','QR_CODE','OTHER') NOT NULL DEFAULT 'RECEIPT',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reimbursement_attachments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reimbursement_expense_types` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`workspace_id` varchar(36) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` text,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reimbursement_expense_types_id` PRIMARY KEY(`id`),
	CONSTRAINT `reimbursement_expense_type_name_unique` UNIQUE(`workspace_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `reimbursement_payment_details` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`reimbursement_id` varchar(36) NOT NULL,
	`upi_id` varchar(255),
	`account_holder_name` varchar(150),
	`bank_name` varchar(150),
	`account_number` varchar(100),
	`ifsc` varchar(20),
	`qr_code_url` varchar(1000),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reimbursement_payment_details_id` PRIMARY KEY(`id`),
	CONSTRAINT `reimbursement_payment_details_unique` UNIQUE(`reimbursement_id`)
);
--> statement-breakpoint
CREATE TABLE `reimbursements` (
	`id` varchar(36) NOT NULL DEFAULT (UUID()),
	`workspace_id` varchar(36) NOT NULL,
	`employee_id` varchar(36) NOT NULL,
	`claim_number` varchar(50) NOT NULL,
	`expense_type_id` varchar(36) NOT NULL,
	`title` varchar(255) NOT NULL,
	`description` text NOT NULL,
	`amount` decimal(15,2) NOT NULL,
	`currency` varchar(3) NOT NULL DEFAULT 'INR',
	`expense_date` date NOT NULL,
	`submitted_at` timestamp NOT NULL DEFAULT (now()),
	`additional_notes` text,
	`payment_method` enum('BANK','UPI','QR') NOT NULL,
	`status` enum('PENDING','APPROVED','REJECTED','PAID') NOT NULL DEFAULT 'PENDING',
	`approved_by_id` varchar(36),
	`approved_at` timestamp,
	`rejected_by_id` varchar(36),
	`rejected_at` timestamp,
	`rejection_reason` text,
	`paid_by_id` varchar(36),
	`paid_at` timestamp,
	`payment_reference` varchar(255),
	`payment_notes` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reimbursements_id` PRIMARY KEY(`id`),
	CONSTRAINT `reimbursements_claim_number_unique` UNIQUE(`claim_number`)
);
--> statement-breakpoint
ALTER TABLE `reimbursement_attachments` ADD CONSTRAINT `reimbursement_attachments_reimbursement_id_reimbursements_id_fk` FOREIGN KEY (`reimbursement_id`) REFERENCES `reimbursements`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursement_attachments` ADD CONSTRAINT `reimbursement_attachments_uploaded_by_id_users_id_fk` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursement_expense_types` ADD CONSTRAINT `reimbursement_expense_types_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursement_payment_details` ADD CONSTRAINT `fk_reimb_pay_details_reimb` FOREIGN KEY (`reimbursement_id`) REFERENCES `reimbursements`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_employee_id_users_id_fk` FOREIGN KEY (`employee_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_expense_type_id_reimbursement_expense_types_id_fk` FOREIGN KEY (`expense_type_id`) REFERENCES `reimbursement_expense_types`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_approved_by_id_users_id_fk` FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_rejected_by_id_users_id_fk` FOREIGN KEY (`rejected_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursements` ADD CONSTRAINT `reimbursements_paid_by_id_users_id_fk` FOREIGN KEY (`paid_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `reimbursement_attachments_claim_idx` ON `reimbursement_attachments` (`reimbursement_id`);--> statement-breakpoint
CREATE INDEX `reimbursement_attachments_uploaded_by_idx` ON `reimbursement_attachments` (`uploaded_by_id`);--> statement-breakpoint
CREATE INDEX `reimbursement_expense_types_workspace_idx` ON `reimbursement_expense_types` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `reimbursement_expense_types_active_idx` ON `reimbursement_expense_types` (`workspace_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `reimbursement_payment_details_reimbursement_idx` ON `reimbursement_payment_details` (`reimbursement_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_workspace_idx` ON `reimbursements` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_employee_idx` ON `reimbursements` (`employee_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_status_idx` ON `reimbursements` (`workspace_id`,`status`);--> statement-breakpoint
CREATE INDEX `reimbursements_submitted_idx` ON `reimbursements` (`workspace_id`,`submitted_at`);--> statement-breakpoint
CREATE INDEX `reimbursements_expense_date_idx` ON `reimbursements` (`workspace_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `reimbursements_expense_type_idx` ON `reimbursements` (`expense_type_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_approved_by_idx` ON `reimbursements` (`approved_by_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_rejected_by_idx` ON `reimbursements` (`rejected_by_id`);--> statement-breakpoint
CREATE INDEX `reimbursements_paid_by_idx` ON `reimbursements` (`paid_by_id`);