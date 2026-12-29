-- Rollback for Migration 0016: Remove one-level task sub-tasks column and constraint
-- WARNING: Existing sub-tasks become top-level tasks once parent_task_id is dropped.

ALTER TABLE `tasks`
  DROP FOREIGN KEY `fk_tasks_parent`,
  DROP INDEX `tasks_ws_parent_idx`,
  DROP INDEX `tasks_parent_idx`,
  DROP COLUMN `parent_task_id`;
