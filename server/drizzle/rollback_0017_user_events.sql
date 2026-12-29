-- Rollback for Migration 0017: Remove user events and invitees tables
DROP TABLE IF EXISTS `user_event_invitees`;
DROP TABLE IF EXISTS `user_events`;
