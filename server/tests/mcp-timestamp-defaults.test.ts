process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST = "mail.example.test";
process.env.SMTP_PORT = "465";
process.env.SMTP_USER = "sender@example.test";
process.env.SMTP_PASS = "secret-pass";

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

test("MCP timestamp defaults: 0020/0021/0022 never auto-update expiry/lock columns on MariaDB-style explicit_defaults_for_timestamp=0", async () => {
  const conn = await mysql.createConnection({
    uri: process.env.DATABASE_URL,
    multipleStatements: true,
    timezone: "Z",
  });

  const prefix = `_tmp_ts_${Date.now().toString(36)}_`;
  const mig20 = fs.readFileSync(path.resolve(__dirname, "../drizzle/0020_mcp_oauth.sql"), "utf8");
  const mig21 = fs.readFileSync(path.resolve(__dirname, "../drizzle/0021_mcp_stage2_writes.sql"), "utf8");
  const mig22 = fs.readFileSync(path.resolve(__dirname, "../drizzle/0022_fix_mcp_timestamp_defaults.sql"), "utf8");
  const mig23 = fs.readFileSync(path.resolve(__dirname, "../drizzle/0023_mcp_auth_state_text.sql"), "utf8");
  const mig12 = fs.readFileSync(path.resolve(__dirname, "../drizzle/0012_email_outbox_and_cron.sql"), "utf8");
  const cronOnlySql = mig12.slice(mig12.indexOf("CREATE TABLE IF NOT EXISTS `cron_locks`"));

  const pfx = (s: string) =>
    s
      .replace(/`cron_locks`/g, `\`${prefix}cron_locks\``)
      .replace(/`mcp_settings`/g, `\`${prefix}mcp_settings\``)
      .replace(/`mcp_oauth_clients`/g, `\`${prefix}mcp_oauth_clients\``)
      .replace(/`mcp_auth_requests`/g, `\`${prefix}mcp_auth_requests\``)
      .replace(/`mcp_auth_codes`/g, `\`${prefix}mcp_auth_codes\``)
      .replace(/`mcp_tokens`/g, `\`${prefix}mcp_tokens\``)
      .replace(/`mcp_audit_logs`/g, `\`${prefix}mcp_audit_logs\``)
      .replace(/`mcp_idempotency_keys`/g, `\`${prefix}mcp_idempotency_keys\``)
      .replace(/REFERENCES `workspaces`/g, `REFERENCES \`${prefix}workspaces\``)
      .replace(/REFERENCES `users`/g, `REFERENCES \`${prefix}users\``)
      .replace(/CONSTRAINT `fk_mcp/g, `CONSTRAINT \`${prefix}fk_mcp`);

  try {
    // Enable MariaDB-style legacy timestamp semantics for this session
    await conn.query("SET SESSION explicit_defaults_for_timestamp = 0");

    await conn.query(`
      CREATE TABLE \`${prefix}workspaces\` (id varchar(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci;
      CREATE TABLE \`${prefix}users\` (id varchar(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci;
    `);
    await conn.query(pfx(cronOnlySql));
    await conn.query(pfx(mig20));
    await conn.query(pfx(mig21));
    await conn.query(pfx(mig22));
    await conn.query(pfx(mig23));

    // Verify 0023 widened mcp_auth_requests.state to TEXT (utf8mb4)
    const [stateCol]: any = await conn.query(
      `SELECT DATA_TYPE, CHARACTER_SET_NAME, COLLATION_NAME
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'state'`,
      [`${prefix}mcp_auth_requests`],
    );
    assert.equal(stateCol.length, 1);
    assert.equal(String(stateCol[0].DATA_TYPE).toLowerCase(), "text");
    assert.equal(String(stateCol[0].CHARACTER_SET_NAME).toLowerCase(), "utf8mb4");

    // Verify NO expiry or lock column has implicit ON UPDATE CURRENT_TIMESTAMP
    const checks: Array<[string, string[]]> = [
      [`${prefix}mcp_tokens`, ["access_expires_at", "refresh_expires_at"]],
      [`${prefix}mcp_auth_requests`, ["expires_at"]],
      [`${prefix}mcp_auth_codes`, ["expires_at"]],
      [`${prefix}mcp_idempotency_keys`, ["locked_until", "expires_at"]],
      [`${prefix}cron_locks`, ["locked_until"]],
    ];

    for (const [tbl, cols] of checks) {
      const [rows]: any = await conn.query(
        `SELECT COLUMN_NAME, COLUMN_DEFAULT, EXTRA
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN (?)`,
        [tbl, cols],
      );
      assert.equal(rows.length, cols.length, `Missing columns in ${tbl}`);
      for (const row of rows) {
        assert.ok(
          !/on update/i.test(String(row.EXTRA || "")),
          `${tbl}.${row.COLUMN_NAME} must NOT have ON UPDATE (got EXTRA="${row.EXTRA}")`,
        );
        assert.ok(
          row.COLUMN_DEFAULT !== null && row.COLUMN_DEFAULT !== undefined,
          `${tbl}.${row.COLUMN_NAME} must have an explicit DEFAULT`,
        );
      }
    }

    // Functional check: updating last_used_at and rotated_at MUST NOT touch access_expires_at / refresh_expires_at
    await conn.query(`INSERT INTO \`${prefix}workspaces\` (id) VALUES ('ws-ts')`);
    await conn.query(`INSERT INTO \`${prefix}users\` (id) VALUES ('u-ts')`);
    const futureAccess = new Date(Date.now() + 60 * 60 * 1000);
    const futureRefresh = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const tokId = crypto.randomUUID();

    await conn.query(
      `INSERT INTO \`${prefix}mcp_tokens\`
       (id, token_family_id, access_token_hash, refresh_token_hash, workspace_id, user_id, client_id_hash, client_id, client_name, scope, access_expires_at, refresh_expires_at)
       VALUES (?, 'fam-1', REPEAT('a', 64), REPEAT('b', 64), 'ws-ts', 'u-ts', REPEAT('c', 64), 'cid', 'Muse', 'mcp:read', ?, ?)`,
      [tokId, futureAccess, futureRefresh],
    );

    const [before]: any = await conn.query(
      `SELECT access_expires_at, refresh_expires_at FROM \`${prefix}mcp_tokens\` WHERE id = ?`,
      [tokId],
    );

    await new Promise((r) => setTimeout(r, 1100));
    await conn.query(
      `UPDATE \`${prefix}mcp_tokens\` SET last_used_at = NOW(), rotated_at = NOW() WHERE id = ?`,
      [tokId],
    );

    const [after]: any = await conn.query(
      `SELECT access_expires_at, refresh_expires_at FROM \`${prefix}mcp_tokens\` WHERE id = ?`,
      [tokId],
    );

    assert.equal(
      new Date(after[0].access_expires_at).getTime(),
      new Date(before[0].access_expires_at).getTime(),
      "Updating last_used_at/rotated_at MUST NOT alter access_expires_at!",
    );
    assert.equal(
      new Date(after[0].refresh_expires_at).getTime(),
      new Date(before[0].refresh_expires_at).getTime(),
      "Updating last_used_at/rotated_at MUST NOT alter refresh_expires_at!",
    );

    // Functional check: updating mcp_auth_requests.status MUST NOT alter expires_at
    const arId = crypto.randomUUID();
    const arExp = new Date(Date.now() + 10 * 60 * 1000);
    await conn.query(
      `INSERT INTO \`${prefix}mcp_auth_requests\`
       (id, client_id, client_id_hash, client_name, client_kind, redirect_uri, code_challenge, code_challenge_method, scope, status, expires_at)
       VALUES (?, 'cid', REPEAT('c', 64), 'Muse', 'dcr', 'https://agent.meta.ai/api/hatch/oauth/callback', 'chal', 'S256', 'mcp:read', 'PENDING', ?)`,
      [arId, arExp],
    );
    const [arBefore]: any = await conn.query(`SELECT expires_at FROM \`${prefix}mcp_auth_requests\` WHERE id = ?`, [arId]);
    await conn.query(`UPDATE \`${prefix}mcp_auth_requests\` SET status = 'APPROVED' WHERE id = ?`, [arId]);
    const [arAfter]: any = await conn.query(`SELECT expires_at FROM \`${prefix}mcp_auth_requests\` WHERE id = ?`, [arId]);
    assert.equal(new Date(arAfter[0].expires_at).getTime(), new Date(arBefore[0].expires_at).getTime());

    // Functional check: 2000-char utf8mb4 state fits cleanly after 0023
    const longState = ("gemini_state_😀_" + "A".repeat(2000)).slice(0, 2000);
    await conn.query(`UPDATE \`${prefix}mcp_auth_requests\` SET state = ? WHERE id = ?`, [longState, arId]);
    const [arState]: any = await conn.query(`SELECT state FROM \`${prefix}mcp_auth_requests\` WHERE id = ?`, [arId]);
    assert.equal(arState[0].state, longState);

    // Functional check: updating mcp_auth_codes.used_at MUST NOT alter expires_at
    const acId = crypto.randomUUID();
    await conn.query(
      `INSERT INTO \`${prefix}mcp_auth_codes\`
       (id, code_hash, token_family_id, workspace_id, user_id, client_id_hash, client_id, client_name, redirect_uri, code_challenge, scope, expires_at)
       VALUES (?, REPEAT('d', 64), 'fam-1', 'ws-ts', 'u-ts', REPEAT('c', 64), 'cid', 'Muse', 'https://agent.meta.ai/api/hatch/oauth/callback', 'chal', 'mcp:read', ?)`,
      [acId, arExp],
    );
    const [acBefore]: any = await conn.query(`SELECT expires_at FROM \`${prefix}mcp_auth_codes\` WHERE id = ?`, [acId]);
    await conn.query(`UPDATE \`${prefix}mcp_auth_codes\` SET used_at = NOW() WHERE id = ?`, [acId]);
    const [acAfter]: any = await conn.query(`SELECT expires_at FROM \`${prefix}mcp_auth_codes\` WHERE id = ?`, [acId]);
    assert.equal(new Date(acAfter[0].expires_at).getTime(), new Date(acBefore[0].expires_at).getTime());

    // Functional check: updating mcp_idempotency_keys.status MUST NOT alter locked_until / expires_at
    const idemId = crypto.randomUUID();
    await conn.query(
      `INSERT INTO \`${prefix}mcp_idempotency_keys\`
       (id, workspace_id, user_id, tool_name, request_key_hash, status, locked_until, expires_at)
       VALUES (?, 'ws-ts', 'u-ts', 'create_task', REPEAT('e', 64), 'IN_PROGRESS', ?, ?)`,
      [idemId, arExp, futureRefresh],
    );
    const [idBefore]: any = await conn.query(`SELECT locked_until, expires_at FROM \`${prefix}mcp_idempotency_keys\` WHERE id = ?`, [idemId]);
    await conn.query(`UPDATE \`${prefix}mcp_idempotency_keys\` SET status = 'SUCCEEDED' WHERE id = ?`, [idemId]);
    const [idAfter]: any = await conn.query(`SELECT locked_until, expires_at FROM \`${prefix}mcp_idempotency_keys\` WHERE id = ?`, [idemId]);
    assert.equal(new Date(idAfter[0].locked_until).getTime(), new Date(idBefore[0].locked_until).getTime());
    assert.equal(new Date(idAfter[0].expires_at).getTime(), new Date(idBefore[0].expires_at).getTime());

    // Functional check: updating cron_locks.last_run_at/last_status MUST NOT alter locked_until
    await conn.query(
      `INSERT INTO \`${prefix}cron_locks\` (job_name, locked_until, locked_by)
       VALUES ('test_job', ?, 'worker-1')`,
      [arExp],
    );
    const [clBefore]: any = await conn.query(`SELECT locked_until FROM \`${prefix}cron_locks\` WHERE job_name = 'test_job'`);
    await conn.query(`UPDATE \`${prefix}cron_locks\` SET last_run_at = NOW(), last_status = 'ok' WHERE job_name = 'test_job'`);
    const [clAfter]: any = await conn.query(`SELECT locked_until FROM \`${prefix}cron_locks\` WHERE job_name = 'test_job'`);
    assert.equal(new Date(clAfter[0].locked_until).getTime(), new Date(clBefore[0].locked_until).getTime());
  } finally {
    await conn.query(
      `DROP TABLE IF EXISTS \`${prefix}cron_locks\`, \`${prefix}mcp_idempotency_keys\`, \`${prefix}mcp_audit_logs\`, \`${prefix}mcp_tokens\`, \`${prefix}mcp_auth_codes\`, \`${prefix}mcp_auth_requests\`, \`${prefix}mcp_oauth_clients\`, \`${prefix}mcp_settings\`, \`${prefix}users\`, \`${prefix}workspaces\``,
    );
    await conn.end();
  }
});
