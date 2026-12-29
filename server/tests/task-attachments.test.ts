import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import mysql from "mysql2/promise";
import { and, eq, inArray } from "drizzle-orm";

const tmpStorageDir = path.join(os.tmpdir(), `origin-crm-att-test-${uuidv4()}`);
process.env.TASK_ATTACHMENTS_DIR = tmpStorageDir;
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  teams,
  tasks,
  taskAssignees,
  taskAttachments,
  activityLogs,
  notifications,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { getTaskAttachmentsStorageConfig } from "../src/modules/tasks/task-attachment.service";

// Minimal valid binary fixtures
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const VALID_PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", "latin1");
const FAKE_EXE_AS_PDF = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
const FAKE_SVG_AS_PNG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "utf8");
const FAKE_HTML_AS_TXT = Buffer.from("<!DOCTYPE html><html><body><script>alert(1)</script></body></html>", "utf8");
const FAKE_PHP_AS_CSV = Buffer.from("<?php echo 'pwn'; ?>", "utf8");

function buildMiniZip(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const data = e.content;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8); // stored (no compression)
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, data);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

let server: http.Server;
let baseUrl = "";

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  adminRole: uuidv4(),
  managerRole: uuidv4(),
  empRole: uuidv4(),
  admin: uuidv4(),
  manager: uuidv4(),
  creator: uuidv4(),
  assignee: uuidv4(),
  otherEmp: uuidv4(),
  wsBOwner: uuidv4(),
  parentTask: uuidv4(),
  subTask: uuidv4(),
  limitTask: uuidv4(),
  quotaTask: uuidv4(),
};

const tokens: Record<string, string> = {};

async function uploadOne(
  taskId: string,
  token: string,
  workspaceId: string,
  filename: string,
  content: Buffer,
  mimeType = "application/octet-stream",
) {
  const fd = new FormData();
  fd.append("files", new Blob([new Uint8Array(content)], { type: mimeType }), filename);
  const res = await fetch(`${baseUrl}/api/tasks/${taskId}/attachments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
    },
    body: fd,
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function listNonTmpFiles(dir: string): Promise<string[]> {
  try {
    const items = await fsp.readdir(dir);
    return items.filter((n) => n !== "_tmp");
  } catch {
    return [];
  }
}

async function listTmpFiles(dir: string): Promise<string[]> {
  try {
    return await fsp.readdir(path.join(dir, "_tmp"));
  } catch {
    return [];
  }
}

function splitSqlStatements(sqlText: string): string[] {
  return sqlText
    .split(/;\s*\r?\n/)
    .map((s) => s.replace(/--[^\n]*\n?/g, "").trim())
    .filter(Boolean);
}

describe("Migration 0018 & latin1_swedish_ci compatibility", () => {
  test("creates latin1 FKs, utf8mb4 filenames, ON DELETE SET NULL/CASCADE, and latin1 activity_logs compatibility", async () => {
    const dbUrl = new URL(process.env.DATABASE_URL!);
    const currentDb = dbUrl.pathname.slice(1);
    const pfx = `ta18_${uuidv4().slice(0, 8)}_`;
    const tWs = `${pfx}workspaces`;
    const tUsers = `${pfx}users`;
    const tTasks = `${pfx}tasks`;
    const tAtt = `${pfx}task_attachments`;
    const tAct = `${pfx}activity_logs`;

    const rewrite = (raw: string) =>
      raw
        .replace(/`workspaces`/g, `\`${tWs}\``)
        .replace(/`users`/g, `\`${tUsers}\``)
        .replace(/`tasks`/g, `\`${tTasks}\``)
        .replace(/`task_attachments`/g, `\`${tAtt}\``)
        .replace(/`fk_taskatt_/g, `\`fk_${pfx}taskatt_`);

    const conn = await mysql.createConnection({
      host: dbUrl.hostname,
      port: dbUrl.port ? Number(dbUrl.port) : 3306,
      user: decodeURIComponent(dbUrl.username),
      password: decodeURIComponent(dbUrl.password),
      database: currentDb,
    });

    try {
      await conn.query(`CREATE TABLE \`${tWs}\` (id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`);
      await conn.query(`CREATE TABLE \`${tUsers}\` (id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE latin1_swedish_ci`);
      await conn.query(`CREATE TABLE \`${tTasks}\` (id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci PRIMARY KEY, workspace_id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`);
      // Simulate live latin1 activity_logs.action & action_title with utf8mb4 JSON details
      await conn.query(`CREATE TABLE \`${tAct}\` (id int AUTO_INCREMENT PRIMARY KEY, action varchar(100) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL, action_title varchar(255) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL, details longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin) ENGINE=InnoDB`);

      const up = rewrite(fs.readFileSync(path.resolve(__dirname, "../drizzle/0018_task_attachments.sql"), "utf8"));
      for (const stmt of splitSqlStatements(up)) await conn.query(stmt);

      const [cols] = (await conn.query(
        `SELECT COLUMN_NAME, COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CHARACTER_SET_NAME IS NOT NULL`,
        [currentDb, tAtt],
      )) as any;
      const colMap = new Map(cols.map((c: any) => [c.COLUMN_NAME, c.COLLATION_NAME]));
      assert.equal(colMap.get("workspace_id"), "latin1_swedish_ci");
      assert.equal(colMap.get("task_id"), "latin1_swedish_ci");
      assert.equal(colMap.get("uploaded_by_id"), "latin1_swedish_ci");
      assert.equal(colMap.get("id"), "utf8mb4_unicode_ci");
      assert.equal(colMap.get("original_name"), "utf8mb4_unicode_ci");
      assert.equal(colMap.get("storage_key"), "utf8mb4_unicode_ci");

      await conn.query("SET NAMES utf8mb4");
      const wsId = uuidv4(), uId = uuidv4(), taskId = uuidv4(), attId = uuidv4();
      const hindiEmojiName = "रिपोर्ट_₹500_🎉.pdf";
      await conn.execute(`INSERT INTO \`${tWs}\` (id) VALUES (?)`, [wsId]);
      await conn.execute(`INSERT INTO \`${tUsers}\` (id) VALUES (?)`, [uId]);
      await conn.execute(`INSERT INTO \`${tTasks}\` (id, workspace_id) VALUES (?, ?)`, [taskId, wsId]);
      await conn.execute(
        `INSERT INTO \`${tAtt}\` (id, workspace_id, task_id, uploaded_by_id, original_name, storage_key, mime_type, extension, size_bytes) VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', 'pdf', 1234)`,
        [attId, wsId, taskId, uId, hindiEmojiName, `${uuidv4()}.pdf`],
      );

      // ASCII action/action_title + UTF-8 filename inside JSON details succeeds on latin1 table
      await conn.execute(
        `INSERT INTO \`${tAct}\` (action, action_title, details) VALUES (?, ?, ?)`,
        ["Attachment added", "added 1 attachment to a task", JSON.stringify({ name: hindiEmojiName })],
      );
      const [[attRow]] = (await conn.execute(`SELECT original_name FROM \`${tAtt}\` WHERE id = ?`, [attId])) as any;
      assert.equal(attRow.original_name, hindiEmojiName);

      // Deleting user keeps attachment row (ON DELETE SET NULL)
      await conn.execute(`DELETE FROM \`${tUsers}\` WHERE id = ?`, [uId]);
      const [[afterUserDel]] = (await conn.execute(`SELECT uploaded_by_id FROM \`${tAtt}\` WHERE id = ?`, [attId])) as any;
      assert.equal(afterUserDel.uploaded_by_id, null);

      // Deleting task cascades attachment row
      await conn.execute(`DELETE FROM \`${tTasks}\` WHERE id = ?`, [taskId]);
      const [afterTaskDel] = (await conn.execute(`SELECT id FROM \`${tAtt}\` WHERE id = ?`, [attId])) as any;
      assert.equal(afterTaskDel.length, 0);

      const down = rewrite(fs.readFileSync(path.resolve(__dirname, "../drizzle/rollback_0018_task_attachments.sql"), "utf8"));
      for (const stmt of splitSqlStatements(down)) await conn.query(stmt);
    } finally {
      try {
        for (const t of [tAct, tAtt, tTasks, tUsers, tWs]) {
          await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
        }
      } finally {
        await conn.end();
      }
    }
  });
});

describe("Task Attachments: prod safety, validation, permissions, limits, activity & delete cleanup", () => {
  before(async () => {
    const pw = await argon2.hash("Password123!");
    const tag = ids.wsA.slice(0, 8);

    await db.insert(workspaces).values([
      { id: ids.wsA, name: `TA WS A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `TA WS B ${tag}`, timezone: "UTC" },
    ]);

    const [permUM] = await db.select().from(permissions).where(eq(permissions.name, "user_management")).limit(1);
    const [permTM] = await db.select().from(permissions).where(eq(permissions.name, "team_management")).limit(1);
    assert.ok(permUM && permTM);

    await db.insert(roles).values([
      { id: ids.adminRole, name: `TAAdm-${tag}`, description: "test" },
      { id: ids.managerRole, name: `TAMgr-${tag}`, description: "test" },
      { id: ids.empRole, name: `TAEmp-${tag}`, description: "test" },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: ids.adminRole, permissionId: permUM.id },
      { roleId: ids.managerRole, permissionId: permTM.id },
    ]);

    await db.insert(teams).values([{ id: ids.team1, name: `TA Team ${tag}`, workspaceId: ids.wsA }]);

    await db.insert(users).values([
      { id: ids.admin, name: "TA Admin", email: `ta_adm_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.manager, name: "TA Manager", email: `ta_mgr_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.creator, name: "TA Creator", email: `ta_cre_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.assignee, name: "TA Assignee", email: `ta_asg_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.otherEmp, name: "TA Other", email: `ta_oth_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.wsBOwner, name: "TA WSB", email: `ta_wsb_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.admin, roleId: ids.adminRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.manager, roleId: ids.managerRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.creator, roleId: ids.empRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.assignee, roleId: ids.empRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.otherEmp, roleId: ids.empRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBOwner, roleId: ids.adminRole },
    ]);

    for (const [key, uid, rid, ws] of [
      ["admin", ids.admin, ids.adminRole, ids.wsA],
      ["manager", ids.manager, ids.managerRole, ids.wsA],
      ["creator", ids.creator, ids.empRole, ids.wsA],
      ["assignee", ids.assignee, ids.empRole, ids.wsA],
      ["otherEmp", ids.otherEmp, ids.empRole, ids.wsA],
      ["wsBOwner", ids.wsBOwner, ids.adminRole, ids.wsB],
    ] as const) {
      tokens[key] = generateTokens({ userId: uid, email: `${key}@test.local`, roleId: rid, workspaceId: ws }).accessToken;
    }

    await db.insert(tasks).values([
      {
        id: ids.parentTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.creator,
        assigneeId: ids.assignee,
        title: "TA Parent Task",
        priority: "MEDIUM",
        status: "TODO",
      },
      {
        id: ids.subTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.otherEmp, // sub-task created by otherEmp
        assigneeId: null,
        parentTaskId: ids.parentTask,
        title: "TA Sub Task",
        priority: "MEDIUM",
        status: "TODO",
      },
      {
        id: ids.limitTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.creator,
        assigneeId: ids.creator,
        title: "TA Limit Task",
        priority: "LOW",
        status: "TODO",
      },
      {
        id: ids.quotaTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.creator,
        assigneeId: ids.creator,
        title: "TA Quota Task",
        priority: "LOW",
        status: "TODO",
      },
    ]);

    await db.insert(taskAssignees).values([
      { taskId: ids.parentTask, userId: ids.assignee },
    ]);

    server = app.listen(0);
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      (server as any)?.closeAllConnections?.();
      server?.close();
      await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
      await db.delete(roles).where(inArray(roles.id, [ids.adminRole, ids.managerRole, ids.empRole]));
      await db
        .delete(users)
        .where(inArray(users.id, [ids.admin, ids.manager, ids.creator, ids.assignee, ids.otherEmp, ids.wsBOwner]));
      await fsp.rm(tmpStorageDir, { recursive: true, force: true }).catch(() => {});
    } finally {
      await (db as any).$client?.end?.();
    }
  });

  test("Production TASK_ATTACHMENTS_DIR safety rejects missing, app-root, and public_html paths without crashing", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDir = process.env.TASK_ATTACHMENTS_DIR;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.TASK_ATTACHMENTS_DIR;
      assert.equal(getTaskAttachmentsStorageConfig().enabled, false);
      const disabledRes = await uploadOne(ids.parentTask, tokens.creator, ids.wsA, "ok.png", VALID_PNG, "image/png");
      assert.equal(disabledRes.status, 503);

      process.env.TASK_ATTACHMENTS_DIR = path.join(process.cwd(), "uploads", "task-attachments");
      assert.equal(getTaskAttachmentsStorageConfig().enabled, false);

      process.env.TASK_ATTACHMENTS_DIR = "/home/user/public_html/attachments";
      assert.equal(getTaskAttachmentsStorageConfig().enabled, false);

      process.env.TASK_ATTACHMENTS_DIR = tmpStorageDir;
      assert.equal(getTaskAttachmentsStorageConfig().enabled, true);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.TASK_ATTACHMENTS_DIR = prevDir;
    }
  });

  test("Rejects executables, scripts, HTML, SVG, macro Office, empty files, and disguised content with zero temp leftovers", async () => {
    const fakeCases: Array<[string, Buffer, string]> = [
      ["malware.exe", FAKE_EXE_AS_PDF, "application/octet-stream"],
      ["invoice.pdf", FAKE_EXE_AS_PDF, "application/pdf"],
      ["icon.svg", FAKE_SVG_AS_PNG, "image/svg+xml"],
      ["logo.png", FAKE_SVG_AS_PNG, "image/png"],
      ["page.html", FAKE_HTML_AS_TXT, "text/html"],
      ["notes.txt", FAKE_HTML_AS_TXT, "text/plain"],
      ["sheet.csv", FAKE_PHP_AS_CSV, "text/csv"],
      ["macro.docm", buildMiniZip([{ name: "[Content_Types].xml", content: Buffer.from("<x/>") }]), "application/octet-stream"],
      ["fake.docx", buildMiniZip([{ name: "hello.txt", content: Buffer.from("hi") }]), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["empty.txt", Buffer.alloc(0), "text/plain"],
    ];

    for (const [name, buf, mime] of fakeCases) {
      const res = await uploadOne(ids.parentTask, tokens.creator, ids.wsA, name, buf, mime);
      assert.equal(res.status, 400, `Expected 400 for fake/blocked file ${name}, got ${res.status}`);
    }

    assert.equal((await listTmpFiles(tmpStorageDir)).length, 0, "Temp files must be cleaned up on rejection");
    assert.equal((await listNonTmpFiles(tmpStorageDir)).length, 0, "No rejected files may reach final storage");

    // Valid DOCX passes central directory inspection
    const realDocx = buildMiniZip([
      { name: "[Content_Types].xml", content: Buffer.from("<Types/>") },
      { name: "word/document.xml", content: Buffer.from("<document/>") },
    ]);
    const okDocx = await uploadOne(ids.parentTask, tokens.creator, ids.wsA, "spec.docx", realDocx);
    assert.equal(okDocx.status, 201);
  });

  test("Enforces upload/view/delete permissions on tasks & sub-tasks, security headers, Range 206, activity & notification", async () => {
    // Manager (neither creator nor assignee) is VIEW-ONLY on top-level task
    const mgrUp = await uploadOne(ids.parentTask, tokens.manager, ids.wsA, "mgr.png", VALID_PNG, "image/png");
    assert.equal(mgrUp.status, 403);
    // Unrelated employee cannot upload
    const othUp = await uploadOne(ids.parentTask, tokens.otherEmp, ids.wsA, "oth.png", VALID_PNG, "image/png");
    assert.equal(othUp.status, 403);
    // Cross-workspace cannot upload
    const xwsUp = await uploadOne(ids.parentTask, tokens.wsBOwner, ids.wsB, "xws.png", VALID_PNG, "image/png");
    assert.equal(xwsUp.status, 404);

    // Assignee uploads a valid PNG (UTF-8 Hindi + emoji filename) to parent task
    const pngUp = await uploadOne(ids.parentTask, tokens.assignee, ids.wsA, "स्क्रीनशॉट_✅.png", VALID_PNG, "image/png");
    assert.equal(pngUp.status, 201);
    const pngAtt = pngUp.body.data.items.find((i: any) => i.originalName === "स्क्रीनशॉट_✅.png");
    assert.ok(pngAtt);

    // Creator uploads a TXT to parent task (must download as attachment)
    const txtUp = await uploadOne(ids.parentTask, tokens.creator, ids.wsA, "notes.txt", Buffer.from("Line 1\nLine 2\n"), "text/plain");
    assert.equal(txtUp.status, 201);
    const txtAtt = txtUp.body.data.items.find((i: any) => i.originalName === "notes.txt");
    assert.ok(txtAtt);

    // Check view/download permissions & headers
    const unauth = await fetch(`${baseUrl}/api/tasks/attachments/${pngAtt.id}/file`);
    assert.equal(unauth.status, 401);

    const otherView = await fetch(`${baseUrl}/api/tasks/attachments/${pngAtt.id}/file`, {
      headers: { Authorization: `Bearer ${tokens.otherEmp}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(otherView.status, 403);

    const mgrView = await fetch(`${baseUrl}/api/tasks/attachments/${pngAtt.id}/file`, {
      headers: { Authorization: `Bearer ${tokens.manager}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(mgrView.status, 200);
    assert.equal(mgrView.headers.get("x-content-type-options"), "nosniff");
    assert.equal(mgrView.headers.get("cache-control"), "private, no-store");
    assert.ok(mgrView.headers.get("content-disposition")?.startsWith("inline;"));

    // HTTP Range 206 support for inline preview streaming
    const rangeRes = await fetch(`${baseUrl}/api/tasks/attachments/${pngAtt.id}/file`, {
      headers: {
        Authorization: `Bearer ${tokens.creator}`,
        "x-workspace-id": ids.wsA,
        Range: "bytes=0-7",
      },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 8);

    // TXT forces Content-Disposition: attachment
    const txtDl = await fetch(`${baseUrl}/api/tasks/attachments/${txtAtt.id}/file`, {
      headers: { Authorization: `Bearer ${tokens.creator}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(txtDl.status, 200);
    assert.ok(txtDl.headers.get("content-disposition")?.startsWith("attachment;"));

    // Assignee cannot delete creator's file
    const asgDelCreatorFile = await fetch(`${baseUrl}/api/tasks/attachments/${txtAtt.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokens.assignee}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(asgDelCreatorFile.status, 403);

    // Sub-task: parent creator AND parent assignee CAN upload! Team Manager CANNOT!
    const subByParentAssignee = await uploadOne(ids.subTask, tokens.assignee, ids.wsA, "sub-file.pdf", VALID_PDF, "application/pdf");
    assert.equal(subByParentAssignee.status, 201);
    const subAtt = subByParentAssignee.body.data.items[0];

    const subByMgr = await uploadOne(ids.subTask, tokens.manager, ids.wsA, "mgr-sub.pdf", VALID_PDF, "application/pdf");
    assert.equal(subByMgr.status, 403);

    // Sub-task delete: parent creator CAN delete sub-task attachment!
    const delByParentCreator = await fetch(`${baseUrl}/api/tasks/attachments/${subAtt.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokens.creator}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(delByParentCreator.status, 200);

    // Re-upload one file to sub-task to verify parent delete cleanup!
    const subReup = await uploadOne(ids.subTask, tokens.creator, ids.wsA, "sub-cleanup.pdf", VALID_PDF, "application/pdf");
    assert.equal(subReup.status, 201);

    // Wait briefly for fire-and-forget task.attachment_added notification
    let foundNotif = false;
    for (let i = 0; i < 15; i++) {
      const notifs = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.type, "task.attachment_added"),
            eq(notifications.recipientId, ids.creator),
          ),
        );
      if (notifs.length > 0) {
        foundNotif = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(foundNotif, "Expected task.attachment_added bell notification for creator");

    // Activity logs keep pure ASCII action/action_title with UTF-8 filename in JSON details
    const acts = await db
      .select()
      .from(activityLogs)
      .where(and(eq(activityLogs.workspaceId, ids.wsA), eq(activityLogs.entityId, ids.parentTask)));
    const addAct = acts.find((a) => a.action === "Attachment added");
    assert.ok(addAct);
    assert.match(addAct.actionTitle || "", /^[\x20-\x7e]+$/);

    // Deleting parent task previews exact attachment count & removes ALL parent + sub-task files from disk
    const previewRes = await fetch(`${baseUrl}/api/tasks/${ids.parentTask}/delete-preview`, {
      headers: { Authorization: `Bearer ${tokens.admin}`, "x-workspace-id": ids.wsA },
    });
    const previewBody = (await previewRes.json()) as any;
    assert.equal(previewRes.status, 200);
    assert.equal(previewBody.data.attachmentCount, 4, "3 on parent (docx+png+txt) + 1 on sub-task");

    const beforeFiles = await listNonTmpFiles(tmpStorageDir);
    assert.equal(beforeFiles.length, 4);

    const delParent = await fetch(`${baseUrl}/api/tasks/${ids.parentTask}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokens.admin}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(delParent.status, 200);

    const afterFiles = await listNonTmpFiles(tmpStorageDir);
    assert.equal(afterFiles.length, 0, "All parent & sub-task files must be deleted from disk on parent delete");
  });

  test("Enforces 10-file per-task limit and concurrency-safe TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES cap", async () => {
    // 1. Upload 10 small valid TXT files to limitTask -> 11th must fail with 400
    for (let i = 1; i <= 10; i++) {
      const r = await uploadOne(ids.limitTask, tokens.creator, ids.wsA, `f${i}.txt`, Buffer.from(`file ${i}\n`), "text/plain");
      assert.equal(r.status, 201, `File #${i} should succeed`);
    }
    const eleventh = await uploadOne(ids.limitTask, tokens.creator, ids.wsA, "f11.txt", Buffer.from("too many\n"), "text/plain");
    assert.equal(eleventh.status, 400);
    assert.equal(eleventh.body?.error?.code || eleventh.body?.code, "TASK_FILE_COUNT_LIMIT");

    // 2. Concurrent workspace cap enforcement: set cap to current usage + 100 bytes
    const [usageRow] = await db
      .select({ id: taskAttachments.id, sizeBytes: taskAttachments.sizeBytes })
      .from(taskAttachments)
      .where(eq(taskAttachments.workspaceId, ids.wsA));
    const listRes = await fetch(`${baseUrl}/api/tasks/${ids.limitTask}/attachments`, {
      headers: { Authorization: `Bearer ${tokens.creator}`, "x-workspace-id": ids.wsA },
    });
    const listJson = (await listRes.json()) as any;
    const used = Number(listJson.data.limits.workspaceBytesUsed);
    assert.ok(usageRow && used > 0);

    const prevCap = process.env.TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES;
    try {
      process.env.TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES = String(used + 100);
      const payload80 = Buffer.from("x".repeat(80));
      // Fire 3 concurrent 80-byte uploads: ONLY 1 may succeed!
      const results = await Promise.all([
        uploadOne(ids.quotaTask, tokens.creator, ids.wsA, "c1.txt", payload80, "text/plain"),
        uploadOne(ids.quotaTask, tokens.creator, ids.wsA, "c2.txt", payload80, "text/plain"),
        uploadOne(ids.quotaTask, tokens.creator, ids.wsA, "c3.txt", payload80, "text/plain"),
      ]);
      const okCount = results.filter((r) => r.status === 201).length;
      const fullCount = results.filter((r) => r.status === 507).length;
      assert.equal(okCount, 1, "Exactly one concurrent upload may fit inside remaining 100 bytes");
      assert.equal(fullCount, 2, "Remaining two concurrent uploads must fail with 507");
      assert.equal((await listTmpFiles(tmpStorageDir)).length, 0);
      assert.equal((await listNonTmpFiles(tmpStorageDir)).length, 11, "10 on limitTask + 1 winner on quotaTask");
    } finally {
      if (prevCap === undefined) delete process.env.TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES;
      else process.env.TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES = prevCap;
    }
  });
});
