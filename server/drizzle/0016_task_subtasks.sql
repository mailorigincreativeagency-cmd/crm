-- Migration 0016: One-level task sub-tasks via self-referencing tasks.parent_task_id
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- parent_task_id matches live tasks.id collation (latin1_swedish_ci).
-- No new text columns are added; sub-tasks reuse existing tasks/task_comments/task_assignees columns.

ALTER TABLE `tasks`
  ADD COLUMN `parent_task_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL,
  ADD KEY `tasks_parent_idx` (`parent_task_id`),
  ADD KEY `tasks_ws_parent_idx` (`workspace_id`, `parent_task_id`),
  ADD CONSTRAINT `fk_tasks_parent`
    FOREIGN KEY (`parent_task_id`) REFERENCES `tasks` (`id`)
    ON DELETE CASCADE;
