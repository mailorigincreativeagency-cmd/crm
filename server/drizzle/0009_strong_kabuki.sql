ALTER TABLE `reimbursement_attachments` DROP FOREIGN KEY `reimbursement_attachments_reimbursement_id_reimbursements_id_fk`;
--> statement-breakpoint
ALTER TABLE `reimbursement_attachments` DROP FOREIGN KEY `reimbursement_attachments_uploaded_by_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `reimbursement_attachments` ADD CONSTRAINT `fk_reimb_att_reimb` FOREIGN KEY (`reimbursement_id`) REFERENCES `reimbursements`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reimbursement_attachments` ADD CONSTRAINT `fk_reimb_att_uploader` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;