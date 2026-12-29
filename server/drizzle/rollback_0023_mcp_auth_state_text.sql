-- Rollback Migration 0023: Restore mcp_auth_requests.state to VARCHAR(512) (utf8mb4)
-- Clears any state values longer than 512 characters before shrinking the column.

UPDATE `mcp_auth_requests`
SET `state` = NULL
WHERE CHAR_LENGTH(`state`) > 512;

ALTER TABLE `mcp_auth_requests`
  MODIFY COLUMN `state` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL;
