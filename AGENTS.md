# Project Rules

## Git & Pushing

- Primary branch is `main` on `origin` (`https://github.com/mailorigincreativeagency-cmd/crm.git`).
- **Never** force push (`--force`, `-f`, or `--force-with-lease`).
- Keep feature branches **local** until approved.
- **Always ask** the user before pushing.

## Safety & Environment

- Never commit `.env` files, secrets, uploads, logs, or database dumps.
- Never connect to any TaskFlow or live production database from local development or tests.
- Never hard-code passwords or real credentials in source files, seed files, or SQL scripts.
