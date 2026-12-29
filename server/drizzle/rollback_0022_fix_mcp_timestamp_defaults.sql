-- Rollback Migration 0022: Intentional no-op.
-- Re-introducing implicit ON UPDATE CURRENT_TIMESTAMP on expires_at / locked_until columns
-- causes immediate token expiration and broken lock windows on MariaDB 10.11.
-- Existing MCP tables and data are unaffected by keeping explicit DEFAULT CURRENT_TIMESTAMP.
SELECT 1;
