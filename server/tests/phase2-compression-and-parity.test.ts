import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { eq, inArray } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

let tmpRoot = "";
let tmpAvatars = "";
let tmpReimb = "";
let tmpTaskAtt = "";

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
  attendance,
  leaves,
  leaveTypes,
  reimbursementExpenseTypes,
  reimbursements,
  reimbursementAttachments,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { getWorkspaceDateString, getUTCFromLocal } from "../src/utils/timezone";

let server: http.Server;
let baseUrl = "";
const prevEnv: Record<string, string | undefined> = {};

function shiftIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function rawRequest(
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
  body?: string,
) {
  return new Promise<{
    status: number;
    headers: http.IncomingHttpHeaders;
    raw: Buffer;
  }>((resolve, reject) => {
    const u = new URL(baseUrl + reqPath);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers: {
          ...headers,
          ...(body ? { "Content-Length": String(Buffer.byteLength(body)) } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            raw: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

function decodeBody(raw: Buffer, enc: string | undefined): Buffer {
  if (enc === "gzip") return zlib.gunzipSync(raw);
  if (enc === "deflate") return zlib.inflateSync(raw);
  if (enc === "br") return zlib.brotliDecompressSync(raw);
  return raw;
}

const tag = uuidv4().slice(0, 8);
const TZ = "Asia/Kolkata";
const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  team2: uuidv4(),
  teamB: uuidv4(),
  roleAdmin: uuidv4(),
  roleHr: uuidv4(),
  roleMgr: uuidv4(),
  roleEmp: uuidv4(),
  roleWsB: uuidv4(),
  admin: uuidv4(),
  hr: uuidv4(),
  mgr: uuidv4(),
  emp: uuidv4(),
  emp2: uuidv4(),
  wsBUser: uuidv4(),
  leaveType1: uuidv4(),
  leaveType2: uuidv4(),
  expType: uuidv4(),
  reimbClaim: uuidv4(),
  reimbAtt: uuidv4(),
  taskOverdueEmp: uuidv4(),
  taskTodayEmp: uuidv4(),
  taskHiddenParent: uuidv4(),
  taskOrphanSub: uuidv4(),
  taskTeam2: uuidv4(),
  taskDoneToday: uuidv4(),
  taskWsB: uuidv4(),
  taskAttId: uuidv4(),
};

const tokens = {
  admin: "",
  hr: "",
  mgr: "",
  emp: "",
  wsB: "",
};

const avatarFilename = `${uuidv4()}.png`;
const reimbFilename = `receipt-${tag}.png`;
const attStorageKey = `${uuidv4()}.txt`;
const attRangeStorageKey = `${uuidv4()}.png`;
const attRangeId = uuidv4();
const SAMPLE_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);
const SAMPLE_TEXT = Buffer.from(
  "Phase 2 attachment download integrity check payload! ".repeat(80),
  "utf8",
);
const LOGIN_PASSWORD = "LoginPass#2026!";

describe("Phase 2: Compression safety, batched live-activity, grouped HR charts & role parity", () => {
  let todayIso = "";
  let yesterdayIso = "";
  let twoDaysAgoIso = "";

  before(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tf-p2-"));
    tmpAvatars = path.join(tmpRoot, "avatars");
    tmpReimb = path.join(tmpRoot, "reimbursements");
    tmpTaskAtt = path.join(tmpRoot, "task-attachments");
    await fs.mkdir(tmpAvatars, { recursive: true });
    await fs.mkdir(tmpReimb, { recursive: true });
    await fs.mkdir(tmpTaskAtt, { recursive: true });

    prevEnv.AVATARS_DIR = process.env.AVATARS_DIR;
    prevEnv.REIMBURSEMENTS_DIR = process.env.REIMBURSEMENTS_DIR;
    prevEnv.TASK_ATTACHMENTS_DIR = process.env.TASK_ATTACHMENTS_DIR;
    process.env.AVATARS_DIR = tmpAvatars;
    process.env.REIMBURSEMENTS_DIR = tmpReimb;
    process.env.TASK_ATTACHMENTS_DIR = tmpTaskAtt;

    await fs.writeFile(path.join(tmpAvatars, avatarFilename), SAMPLE_PNG);
    await fs.writeFile(path.join(tmpReimb, reimbFilename), SAMPLE_PNG);
    await fs.writeFile(path.join(tmpTaskAtt, attStorageKey), SAMPLE_TEXT);
    await fs.writeFile(path.join(tmpTaskAtt, attRangeStorageKey), SAMPLE_PNG);

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    todayIso = getWorkspaceDateString(TZ, new Date());
    yesterdayIso = shiftIso(todayIso, -1);
    twoDaysAgoIso = shiftIso(todayIso, -2);
    const pw = await argon2.hash(LOGIN_PASSWORD);

    await db.insert(workspaces).values([
      { id: ids.wsA, name: `P2 WS A ${tag}`, timezone: TZ },
      { id: ids.wsB, name: `P2 WS B ${tag}`, timezone: "UTC" },
    ]);

    const permRows = await db.select().from(permissions);
    const pMap = new Map(permRows.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = pMap.get(name);
      assert.ok(id, `Permission ${name} must exist`);
      return id;
    };

    await db.insert(roles).values([
      { id: ids.roleAdmin, name: `P2Adm-${tag}`, description: "test" },
      { id: ids.roleHr, name: `P2Hr-${tag}`, description: "test" },
      { id: ids.roleMgr, name: `P2Mgr-${tag}`, description: "test" },
      { id: ids.roleEmp, name: `P2Emp-${tag}`, description: "test" },
      { id: ids.roleWsB, name: `P2WsB-${tag}`, description: "test" },
    ]);

    await db.insert(rolePermissions).values([
      { roleId: ids.roleAdmin, permissionId: need("user_management") },
      { roleId: ids.roleAdmin, permissionId: need("team_management") },
      { roleId: ids.roleAdmin, permissionId: need("hr_dashboard") },
      { roleId: ids.roleAdmin, permissionId: need("my_tasks") },
      { roleId: ids.roleAdmin, permissionId: need("activity_logs") },
      { roleId: ids.roleAdmin, permissionId: need("reimbursements.approve") },
      { roleId: ids.roleHr, permissionId: need("hr_dashboard") },
      { roleId: ids.roleHr, permissionId: need("leave_management") },
      { roleId: ids.roleMgr, permissionId: need("team_management") },
      { roleId: ids.roleMgr, permissionId: need("my_tasks") },
      { roleId: ids.roleEmp, permissionId: need("my_tasks") },
      { roleId: ids.roleEmp, permissionId: need("reimbursements.view") },
      { roleId: ids.roleWsB, permissionId: need("user_management") },
      { roleId: ids.roleWsB, permissionId: need("hr_dashboard") },
    ]);

    await db.insert(teams).values([
      { id: ids.team1, name: `P2 Team1 ${tag}`, workspaceId: ids.wsA },
      { id: ids.team2, name: `P2 Team2 ${tag}`, workspaceId: ids.wsA },
      { id: ids.teamB, name: `P2 TeamB ${tag}`, workspaceId: ids.wsB },
    ]);

    await db.insert(users).values([
      {
        id: ids.admin,
        name: `P2 Admin ${tag}`,
        email: `p2-adm-${tag}@test.local`,
        password: pw,
        isActive: "Active",
        emailVerified: true,
        avatar: `/api/users/avatar/${avatarFilename}`,
      },
      { id: ids.hr, name: `P2 HR ${tag}`, email: `p2-hr-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.mgr, name: `P2 Mgr ${tag}`, email: `p2-mgr-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.emp, name: `P2 Emp ${tag}`, email: `p2-emp-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.emp2, name: `P2 Emp2 ${tag}`, email: `p2-emp2-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.wsBUser, name: `P2 WsB ${tag}`, email: `p2-wsb-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.admin, roleId: ids.roleAdmin, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.hr, roleId: ids.roleHr, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.mgr, roleId: ids.roleMgr, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp2, roleId: ids.roleEmp, teamId: ids.team2 },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBUser, roleId: ids.roleWsB, teamId: ids.teamB },
    ]);

    tokens.admin = generateTokens({ userId: ids.admin, email: `p2-adm-${tag}@test.local`, workspaceId: ids.wsA, role: `P2Adm-${tag}` }).accessToken;
    tokens.hr = generateTokens({ userId: ids.hr, email: `p2-hr-${tag}@test.local`, workspaceId: ids.wsA, role: `P2Hr-${tag}` }).accessToken;
    tokens.mgr = generateTokens({ userId: ids.mgr, email: `p2-mgr-${tag}@test.local`, workspaceId: ids.wsA, role: `P2Mgr-${tag}` }).accessToken;
    tokens.emp = generateTokens({ userId: ids.emp, email: `p2-emp-${tag}@test.local`, workspaceId: ids.wsA, role: `P2Emp-${tag}` }).accessToken;
    tokens.wsB = generateTokens({ userId: ids.wsBUser, email: `p2-wsb-${tag}@test.local`, workspaceId: ids.wsB, role: `P2WsB-${tag}` }).accessToken;

    // Tasks across teams & workspaces
    await db.insert(tasks).values([
      {
        id: ids.taskOverdueEmp,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.mgr,
        assigneeId: ids.emp,
        title: `P2 Overdue Emp ${tag}`,
        description: "Long description ".repeat(40),
        priority: "HIGH",
        status: "TODO",
        dueDate: getUTCFromLocal(yesterdayIso, "00:00", TZ),
      },
      {
        id: ids.taskTodayEmp,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.emp,
        assigneeId: ids.emp,
        title: `P2 Today Emp ${tag}`,
        description: "Due today description ".repeat(40),
        priority: "MEDIUM",
        status: "IN_PROGRESS",
        dueDate: getUTCFromLocal(todayIso, "00:00", TZ),
      },
      {
        id: ids.taskHiddenParent,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.emp2,
        assigneeId: ids.emp2,
        title: `P2 Secret Parent ${tag}`,
        priority: "HIGH",
        status: "TODO",
        dueDate: getUTCFromLocal(twoDaysAgoIso, "00:00", TZ),
      },
      {
        id: ids.taskOrphanSub,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.emp2,
        assigneeId: ids.emp,
        parentTaskId: ids.taskHiddenParent,
        title: `P2 Orphan Sub ${tag}`,
        priority: "URGENT",
        status: "TODO",
        dueDate: getUTCFromLocal(yesterdayIso, "00:00", TZ),
      },
      {
        id: ids.taskTeam2,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.emp2,
        assigneeId: ids.emp2,
        title: `P2 Team2 Overdue ${tag}`,
        priority: "LOW",
        status: "TODO",
        dueDate: getUTCFromLocal(twoDaysAgoIso, "00:00", TZ),
      },
      {
        id: ids.taskDoneToday,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp,
        title: `P2 Done Today ${tag}`,
        priority: "MEDIUM",
        status: "DONE",
        dueDate: getUTCFromLocal(todayIso, "00:00", TZ),
      },
      {
        id: ids.taskWsB,
        workspaceId: ids.wsB,
        teamId: ids.teamB,
        createdById: ids.wsBUser,
        assigneeId: ids.wsBUser,
        title: `P2 WsB Overdue ${tag}`,
        priority: "HIGH",
        status: "TODO",
        dueDate: getUTCFromLocal(yesterdayIso, "00:00", TZ),
      },
    ]);

    await db.insert(taskAssignees).values([
      { id: uuidv4(), taskId: ids.taskOverdueEmp, userId: ids.emp },
      { id: uuidv4(), taskId: ids.taskTodayEmp, userId: ids.emp },
      { id: uuidv4(), taskId: ids.taskHiddenParent, userId: ids.emp2 },
      { id: uuidv4(), taskId: ids.taskOrphanSub, userId: ids.emp },
      { id: uuidv4(), taskId: ids.taskTeam2, userId: ids.emp2 },
      { id: uuidv4(), taskId: ids.taskDoneToday, userId: ids.emp },
      { id: uuidv4(), taskId: ids.taskWsB, userId: ids.wsBUser },
    ]);

    // Task attachments for compression bypass + Range streaming test
    await db.insert(taskAttachments).values([
      {
        id: ids.taskAttId,
        workspaceId: ids.wsA,
        taskId: ids.taskTodayEmp,
        uploadedById: ids.emp,
        originalName: `notes-${tag}.txt`,
        storageKey: attStorageKey,
        mimeType: "text/plain",
        extension: "txt",
        sizeBytes: SAMPLE_TEXT.length,
      },
      {
        id: attRangeId,
        workspaceId: ids.wsA,
        taskId: ids.taskTodayEmp,
        uploadedById: ids.emp,
        originalName: `preview-${tag}.png`,
        storageKey: attRangeStorageKey,
        mimeType: "image/png",
        extension: "png",
        sizeBytes: SAMPLE_PNG.length,
      },
    ]);

    // Reimbursement claim & attachment for compression bypass test
    await db.insert(reimbursementExpenseTypes).values({
      id: ids.expType,
      workspaceId: ids.wsA,
      name: `P2 Travel ${tag}`,
      code: `P2T-${tag}`,
    });
    await db.insert(reimbursements).values({
      id: ids.reimbClaim,
      workspaceId: ids.wsA,
      employeeId: ids.emp,
      claimNumber: `P2-CLM-${tag}`,
      expenseTypeId: ids.expType,
      title: "P2 Receipt Claim",
      description: "Test",
      amount: "100.00",
      currency: "INR",
      expenseDate: todayIso,
      paymentMethod: "UPI",
      status: "PENDING",
    });
    await db.insert(reimbursementAttachments).values({
      id: ids.reimbAtt,
      reimbursementId: ids.reimbClaim,
      name: reimbFilename,
      storageKey: reimbFilename,
      url: `/api/reimbursements/files/${reimbFilename}`,
      mimeType: "image/png",
      sizeBytes: SAMPLE_PNG.length,
      attachmentType: "RECEIPT",
      uploadedById: ids.emp,
    });

    // Mixed-entity activity logs to verify batched getLiveActivity() target resolution & visibility
    const tBase = Date.now();
    await db.insert(activityLogs).values([
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `moved task`,
        entityType: "task",
        entityId: ids.taskTodayEmp,
        details: { newStatus: "In progress" },
        createdAt: new Date(tBase - 1000),
      },
      {
        userId: ids.emp2,
        workspaceId: ids.wsA,
        action: "Update",
        actionTitle: `updated secret task`,
        entityType: "task",
        entityId: ids.taskHiddenParent,
        details: {},
        createdAt: new Date(tBase - 2000),
      },
      {
        userId: ids.admin,
        workspaceId: ids.wsA,
        action: "Update",
        actionTitle: `updated user`,
        entityType: "user",
        entityId: ids.emp,
        details: {},
        createdAt: new Date(tBase - 3000),
      },
      {
        userId: ids.admin,
        workspaceId: ids.wsA,
        action: "Update",
        actionTitle: `updated team`,
        entityType: "team",
        entityId: ids.team1,
        details: {},
        createdAt: new Date(tBase - 4000),
      },
      {
        userId: ids.admin,
        workspaceId: ids.wsA,
        action: "Update",
        actionTitle: `updated role`,
        entityType: "role",
        entityId: ids.roleMgr,
        details: {},
        createdAt: new Date(tBase - 5000),
      },
      {
        userId: ids.admin,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `marked done`,
        entityType: "task",
        entityId: ids.taskDoneToday,
        details: { source: "kanban", oldStatus: "Todo", newStatus: "Done" },
        createdAt: new Date(tBase - 6000),
      },
      {
        userId: ids.wsBUser,
        workspaceId: ids.wsB,
        action: "Update",
        actionTitle: `wsB secret`,
        entityType: "task",
        entityId: ids.taskWsB,
        details: {},
        createdAt: new Date(tBase - 7000),
      },
    ]);

    // Attendance & leave rows for grouped HR chart verification
    await db.insert(attendance).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, date: todayIso, status: "PRESENT", totalMinutes: 480 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.mgr, date: todayIso, status: "LATE", totalMinutes: 420 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp2, date: todayIso, status: "ABSENT", totalMinutes: 0 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, date: yesterdayIso, status: "PRESENT", totalMinutes: 480 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.mgr, date: yesterdayIso, status: "ABSENT", totalMinutes: 0 },
      // wsB row must NEVER leak into wsA HR charts
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBUser, date: todayIso, status: "PRESENT", totalMinutes: 480 },
    ]);

    await db.insert(leaveTypes).values([
      { id: ids.leaveType1, workspaceId: ids.wsA, name: `Casual-${tag}`, color: "#3b82f6", defaultDays: 12, isActive: true },
      { id: ids.leaveType2, workspaceId: ids.wsA, name: `Sick-${tag}`, color: "#ef4444", defaultDays: 6, isActive: true },
    ]);
    await db.insert(leaves).values([
      {
        id: uuidv4(),
        workspaceId: ids.wsA,
        userId: ids.emp,
        leaveTypeId: ids.leaveType1,
        startDate: todayIso,
        endDate: todayIso,
        status: "APPROVED",
        reason: "Test casual",
      },
      {
        id: uuidv4(),
        workspaceId: ids.wsA,
        userId: ids.emp2,
        leaveTypeId: ids.leaveType2,
        startDate: shiftIso(todayIso, -40),
        endDate: shiftIso(todayIso, -38),
        status: "APPROVED",
        reason: "Test sick prev month",
      },
    ]);
  });

  after(async () => {
    try {
      await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(reimbursementAttachments).where(eq(reimbursementAttachments.reimbursementId, ids.reimbClaim));
      await db.delete(reimbursements).where(inArray(reimbursements.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(reimbursementExpenseTypes).where(eq(reimbursementExpenseTypes.workspaceId, ids.wsA));
      await db.delete(taskAttachments).where(eq(taskAttachments.workspaceId, ids.wsA));
      await db.delete(attendance).where(inArray(attendance.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(leaves).where(inArray(leaves.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(leaveTypes).where(inArray(leaveTypes.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(taskAssignees).where(
        inArray(taskAssignees.taskId, [
          ids.taskOverdueEmp,
          ids.taskTodayEmp,
          ids.taskHiddenParent,
          ids.taskOrphanSub,
          ids.taskTeam2,
          ids.taskDoneToday,
          ids.taskWsB,
        ]),
      );
      await db.delete(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(rolePermissions).where(
        inArray(rolePermissions.roleId, [ids.roleAdmin, ids.roleHr, ids.roleMgr, ids.roleEmp, ids.roleWsB]),
      );
      await db.delete(roles).where(
        inArray(roles.id, [ids.roleAdmin, ids.roleHr, ids.roleMgr, ids.roleEmp, ids.roleWsB]),
      );
      await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(users).where(
        inArray(users.id, [ids.admin, ids.hr, ids.mgr, ids.emp, ids.emp2, ids.wsBUser]),
      );
      await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
    } finally {
      if (prevEnv.AVATARS_DIR === undefined) delete process.env.AVATARS_DIR;
      else process.env.AVATARS_DIR = prevEnv.AVATARS_DIR;
      if (prevEnv.REIMBURSEMENTS_DIR === undefined) delete process.env.REIMBURSEMENTS_DIR;
      else process.env.REIMBURSEMENTS_DIR = prevEnv.REIMBURSEMENTS_DIR;
      if (prevEnv.TASK_ATTACHMENTS_DIR === undefined) delete process.env.TASK_ATTACHMENTS_DIR;
      else process.env.TASK_ATTACHMENTS_DIR = prevEnv.TASK_ATTACHMENTS_DIR;

      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("Compression gzips JSON responses >= 1 KB and respects x-no-compression", async () => {
    const gz = await rawRequest("GET", "/api/tasks?paginated=1&page=1&pageSize=25", {
      Authorization: `Bearer ${tokens.admin}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip",
    });
    assert.equal(gz.status, 200);
    assert.equal(gz.headers["content-encoding"], "gzip");
    const decoded = decodeBody(gz.raw, String(gz.headers["content-encoding"]));
    assert.ok(gz.raw.length < decoded.length, "Compressed wire size must be smaller than decoded JSON");
    const json = JSON.parse(decoded.toString("utf8"));
    assert.equal(json.success, true);

    const optOut = await rawRequest("GET", "/api/tasks?paginated=1&page=1&pageSize=25", {
      Authorization: `Bearer ${tokens.admin}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip",
      "x-no-compression": "1",
    });
    assert.equal(optOut.status, 200);
    assert.equal(optOut.headers["content-encoding"], undefined);
  });

  test("Compression does NOT break login (JSON + Set-Cookie), avatar images, reimbursement files, or task attachment downloads/Range", async () => {
    // 1. Login with Accept-Encoding: gzip
    const loginBody = JSON.stringify({
      email: `p2-adm-${tag}@test.local`,
      password: LOGIN_PASSWORD,
    });
    const loginRes = await rawRequest(
      "POST",
      "/api/auth/login",
      {
        "Content-Type": "application/json",
        "Accept-Encoding": "gzip",
      },
      loginBody,
    );
    assert.equal(loginRes.status, 200);
    const loginDecoded = decodeBody(
      loginRes.raw,
      loginRes.headers["content-encoding"] as string | undefined,
    );
    const loginJson = JSON.parse(loginDecoded.toString("utf8"));
    assert.equal(loginJson.success, true);
    assert.ok(loginJson.data?.accessToken, "Access token intact");
    const setCookies = loginRes.headers["set-cookie"] || [];
    assert.ok(
      setCookies.some((c) => c.startsWith("refreshToken=")),
      "refreshToken cookie intact",
    );

    // 2. Avatar image (never compressed, exact bytes)
    const avatarRes = await rawRequest("GET", `/api/users/avatar/${avatarFilename}`, {
      Authorization: `Bearer ${tokens.admin}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip, br",
    });
    assert.equal(avatarRes.status, 200);
    assert.equal(avatarRes.headers["content-encoding"], undefined, "Avatar must skip compression");
    assert.deepEqual(avatarRes.raw, SAMPLE_PNG);

    // 3. Reimbursement file (never compressed, exact bytes — accessed by owning employee)
    const reimbRes = await rawRequest("GET", `/api/reimbursements/files/${reimbFilename}`, {
      Authorization: `Bearer ${tokens.emp}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip, br",
    });
    assert.equal(reimbRes.status, 200);
    assert.equal(reimbRes.headers["content-encoding"], undefined, "Reimbursement file must skip compression");
    assert.deepEqual(reimbRes.raw, SAMPLE_PNG);

    // 4. Task attachment full download (never compressed even though mime is text/plain > 1 KB!)
    const attFull = await rawRequest("GET", `/api/tasks/attachments/${ids.taskAttId}/file`, {
      Authorization: `Bearer ${tokens.emp}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip, br",
    });
    assert.equal(attFull.status, 200);
    assert.equal(attFull.headers["content-encoding"], undefined, "Attachment download must skip compression");
    assert.deepEqual(attFull.raw, SAMPLE_TEXT);

    // 5. Task attachment Range request on inline-safe PNG (206 Partial Content intact, uncompressed)
    const attRange = await rawRequest("GET", `/api/tasks/attachments/${attRangeId}/file?inline=1`, {
      Authorization: `Bearer ${tokens.emp}`,
      "x-workspace-id": ids.wsA,
      "Accept-Encoding": "gzip, br",
      Range: "bytes=0-15",
    });
    assert.equal(attRange.status, 206);
    assert.equal(attRange.headers["content-encoding"], undefined);
    assert.equal(attRange.headers["content-range"], `bytes 0-15/${SAMPLE_PNG.length}`);
    assert.deepEqual(attRange.raw, SAMPLE_PNG.subarray(0, 16));
  });

  test("Dashboard counts, overdue results & visibility rules match across Admin, HR, Manager, Employee & other workspace", async () => {
    const getJson = async (p: string, tok: string, ws: string) => {
      const r = await rawRequest("GET", p, {
        Authorization: `Bearer ${tok}`,
        "x-workspace-id": ws,
        "Accept-Encoding": "gzip",
      });
      const buf = decodeBody(r.raw, r.headers["content-encoding"] as string | undefined);
      return { status: r.status, body: JSON.parse(buf.toString("utf8")) };
    };

    const expectations = [
      { role: "admin", token: tokens.admin, ws: ids.wsA, expectedOverdue: 4, canTeam: true, canWs: true },
      { role: "hr", token: tokens.hr, ws: ids.wsA, expectedOverdue: 0, canTeam: false, canWs: true },
      { role: "mgr", token: tokens.mgr, ws: ids.wsA, expectedOverdue: 1, canTeam: true, canWs: false },
      { role: "emp", token: tokens.emp, ws: ids.wsA, expectedOverdue: 2, canTeam: false, canWs: false },
      { role: "wsB", token: tokens.wsB, ws: ids.wsB, expectedOverdue: 1, canTeam: false, canWs: true },
    ];

    for (const ex of expectations) {
      const [myDay, overdue, sumSelf] = await Promise.all([
        getJson("/api/dashboard/my-day", ex.token, ex.ws),
        getJson("/api/dashboard/overdue", ex.token, ex.ws),
        getJson("/api/dashboard/summary?range=30d&scope=self", ex.token, ex.ws),
      ]);
      assert.equal(myDay.status, 200, `${ex.role} my-day`);
      assert.equal(overdue.status, 200, `${ex.role} overdue`);
      assert.equal(sumSelf.status, 200, `${ex.role} summary self`);

      assert.equal(overdue.body.data.length, ex.expectedOverdue, `${ex.role} /overdue count`);
      assert.equal(myDay.body.data.counts.overdue, ex.expectedOverdue, `${ex.role} my-day counts.overdue`);
      assert.equal(sumSelf.body.data.kpis.overdue, ex.expectedOverdue, `${ex.role} summary.kpis.overdue`);
      assert.equal(sumSelf.body.data.kpis.visibleOverdueTotal, ex.expectedOverdue, `${ex.role} summary.visibleOverdueTotal`);

      const sumTeam = await getJson("/api/dashboard/summary?range=30d&scope=team", ex.token, ex.ws);
      assert.equal(sumTeam.status, ex.canTeam ? 200 : 403, `${ex.role} summary team gate`);
      if (ex.canTeam) {
        assert.equal(sumTeam.body.data.kpis.overdue, 1, `${ex.role} team1 overdue`);
      }

      const sumWs = await getJson("/api/dashboard/summary?range=30d&scope=workspace", ex.token, ex.ws);
      assert.equal(sumWs.status, ex.canWs ? 200 : 403, `${ex.role} summary workspace gate`);
      if (ex.canWs) {
        assert.equal(
          sumWs.body.data.kpis.overdue,
          ex.ws === ids.wsA ? 4 : 1,
          `${ex.role} workspace overdue`,
        );
      }
    }

    // Employee orphan sub-task must NOT leak hidden parent ID or title
    const empOverdue = await getJson("/api/dashboard/overdue", tokens.emp, ids.wsA);
    const orphan = empOverdue.body.data.find((t: any) => t.id === ids.taskOrphanSub);
    assert.ok(orphan);
    assert.equal(orphan.isSubtask, true);
    assert.equal(orphan.canViewParent, false);
    assert.equal(orphan.parentTaskId, null);
    assert.equal(orphan.parentTitle, null);

    // Employee summary self counts exact open top-level tasks (taskOverdueEmp + taskTodayEmp = 2), completed=1, subtasks=1
    const empSum = await getJson("/api/dashboard/summary?range=30d&scope=self", tokens.emp, ids.wsA);
    assert.equal(empSum.body.data.kpis.openTasks, 2);
    assert.equal(empSum.body.data.kpis.dueToday, 1);
    assert.equal(empSum.body.data.kpis.completedInRange, 1);
    assert.equal(empSum.body.data.kpis.assignedSubtasksOpen, 1);
  });

  test("Batched getLiveActivity resolves all entity types accurately and enforces visibility rules", async () => {
    const getAct = async (tok: string, ws: string) => {
      const r = await rawRequest("GET", "/api/dashboard/live-activity?limit=20", {
        Authorization: `Bearer ${tok}`,
        "x-workspace-id": ws,
      });
      return { status: r.status, body: JSON.parse(r.raw.toString("utf8")) };
    };

    const adm = await getAct(tokens.admin, ids.wsA);
    assert.equal(adm.status, 200);
    // Test 2 login adds 1 extra activity log in wsA, so >= 6
    assert.ok(adm.body.total >= 6);
    const targets = new Map<string, string>(
      adm.body.data.map((a: any) => [a.actionTitle, a.target]),
    );
    assert.equal(targets.get("moved task"), `P2 Today Emp ${tag}`);
    assert.equal(targets.get("updated secret task"), `P2 Secret Parent ${tag}`);
    assert.equal(targets.get("updated user"), `P2 Emp ${tag}`);
    assert.equal(targets.get("updated team"), `P2 Team1 ${tag}`);
    assert.equal(targets.get("updated role"), `P2Mgr-${tag}`);
    assert.equal(adm.body.data.some((a: any) => a.actionTitle === "wsB secret"), false);

    // Employee sees ONLY their own activity on visible tasks (1 row)
    const emp = await getAct(tokens.emp, ids.wsA);
    assert.equal(emp.status, 200);
    assert.equal(emp.body.data.length, 1);
    assert.equal(emp.body.data[0].target, `P2 Today Emp ${tag}`);
    assert.equal(emp.body.data[0].user, `P2 Emp ${tag}`);

    // Manager sees team1 activity on visible tasks (does NOT leak emp2's team2 secret task)
    const mgr = await getAct(tokens.mgr, ids.wsA);
    assert.equal(mgr.status, 200);
    assert.equal(mgr.body.data.some((a: any) => a.actionTitle === "updated secret task"), false);
  });

  test("Grouped HR Dashboard getChartData returns exact daily attendance & 6-month leave trends isolated by workspace", async () => {
    const r = await rawRequest(
      "GET",
      `/api/hr-dashboard/charts?dateFrom=${yesterdayIso}&dateTo=${todayIso}`,
      {
        Authorization: `Bearer ${tokens.hr}`,
        "x-workspace-id": ids.wsA,
        "Accept-Encoding": "gzip",
      },
    );
    assert.equal(r.status, 200);
    const buf = decodeBody(r.raw, r.headers["content-encoding"] as string | undefined);
    const json = JSON.parse(buf.toString("utf8"));
    assert.equal(json.success, true);

    const trend = json.data.attendanceTrend as any[];
    // Pure calendar math in IST (+05:30): dateFrom=yesterday..dateTo=today returns EXACTLY 2 days,
    // starting at todayIso and NEVER shifting to tomorrow due to T23:59:59Z!
    const formatLabel = (iso: string) => {
      const [y, m, d] = iso.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      });
    };
    const tomorrowIso = shiftIso(todayIso, 1);
    assert.equal(trend.length, 2, `Expected exactly 2 days, got ${JSON.stringify(trend)}`);
    assert.equal(trend[0].date, formatLabel(todayIso), "End date must NOT shift to tomorrow in IST");
    assert.equal(trend[1].date, formatLabel(yesterdayIso));
    assert.equal(trend.some((t) => t.date === formatLabel(tomorrowIso)), false, "Tomorrow must NEVER appear");
    // Today: emp PRESENT + mgr LATE = 2 present, emp2 ABSENT = 1 absent (wsB excluded!)
    assert.equal(trend[0].present, 2);
    assert.equal(trend[0].absent, 1);
    // Yesterday: emp PRESENT = 1 present, mgr ABSENT = 1 absent
    assert.equal(trend[1].present, 1);
    assert.equal(trend[1].absent, 1);

    // Today's leave count = 1 (Casual)
    assert.equal(json.data.todayLeaveCount, 1);

    // 6-month leave trend contains 6 monthly buckets and sums both approved leaves across months
    assert.equal(json.data.monthlyLeaveTrend.length, 6);
    const totalAcross6Months = json.data.monthlyLeaveTrend.reduce(
      (sum: number, m: any) => sum + Number(m.total || 0),
      0,
    );
    assert.equal(totalAcross6Months, 2);
  });
});
