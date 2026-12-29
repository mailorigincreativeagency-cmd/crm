-- Rollback 0019: Revert task_comments.content back to latin1_swedish_ci
-- WARNING: Under STRICT_TRANS_TABLES, MariaDB/MySQL rejects this rollback if any
-- non-latin1 row exists (ER_TRUNCATED_WRONG_VALUE_FOR_FIELD). Without strict mode,
-- 4-byte emoji, INR symbol (₹), and Hindi are replaced with '?'.
-- Run this read-only check FIRST before rolling back:
--   SELECT COUNT(*) AS will_lose_chars
--   FROM `task_comments`
--   WHERE content <> (CONVERT(CONVERT(content USING latin1) USING utf8mb4) COLLATE utf8mb4_unicode_ci);

ALTER TABLE `task_comments`
  MODIFY COLUMN `content` text CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL;
