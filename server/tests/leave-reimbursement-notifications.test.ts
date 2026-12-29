import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import mysql from "mysql2/promise";
import { and, eq, inArray, sql } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  userPermissions,
  workspaceMembers,
  teams,
  leaveTypes,
  leaves,
  attendance,
  attendanceLogs,
  reimbursementExpenseTypes,
  reimbursements,
  reimbursementPaymentDetails,
  activityLogs,
  emailOutbox,
  notifications,
  notificationPreferences,
  notificationUserSettings,
} from "../src/db/schema";
import { LeaveService } from "../src/modules/leaves/leave.service";
import { ReimbursementService } from "../src/modules/reimbursements/reimbursement.service";
import { notificationService } from "../src/modules/notifications/notification.service";

const leaveService = new LeaveService();
const reimbursementService = new ReimbursementService();

let created0012 = false;
let created0013 = false;

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  empRole: uuidv4(),
  mgrRole: uuidv4(),
  hrRole: uuidv4(),
  adminRole: uuidv4(),
  approverOnlyRole: uuidv4(),
  payerRole: uuidv4(),
  emp: uuidv4(),
  inactiveMgr: uuidv4(),
  activeMgr: uuidv4(),
  hrUser: uuidv4(),
  approverOnly: uuidv4(),
  payer: uuidv4(),
  inactivePayer: uuidv4(),
  wsBPayer: uuidv4(),
  leaveType: uuidv4(),
  expenseType: uuidv4(),
};

const createdPermIds: string[] = [];

function splitSqlStatements(rawSql: string): string[] {
  return rawSql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function ensurePerm(name: string, moduleName: string): Promise<string> {
  const [existing] = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(eq(permissions.name, name))
    .limit(1);
  if (existing) return existing.id;
  const id = uuidv4();
  await db.insert(permissions).values({
    id,
    name,
    description: name,
    module: moduleName,
  });
  createdPermIds.push(id);
  return id;
}

async function waitForAsyncDispatch() {
  await new Promise((r) => setTimeout(r, 250));
}

before(async () => {
  const [t0012] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('email_outbox', 'cron_locks')`,
  )) as any;
  if (!t0012 || t0012.length < 2) {
    const up = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0012_email_outbox_and_cron.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(up)) await db.execute(sql.raw(stmt));
    created0012 = true;
  }

  const [t0013] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('notifications', 'notification_preferences', 'notification_user_settings')`,
  )) as any;
  if (!t0013 || t0013.length < 3) {
    const up = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0013_notifications_and_preferences.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(up)) await db.execute(sql.raw(stmt));
    created0013 = true;
  }

  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Phase2 WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Phase2 WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values({
    id: ids.team1,
    workspaceId: ids.wsA,
    name: "Engineering",
  });

  const payPerm = await ensurePerm("reimbursements.pay", "reimbursements");
  const approvePerm = await ensurePerm("reimbursements.approve", "reimbursements");
  const rejectPerm = await ensurePerm("reimbursements.reject", "reimbursements");
  const viewPerm = await ensurePerm("reimbursements.view", "reimbursements");

  // Look up system role names used by findApprover ("Manager", "HR", "Admin")
  const existingRoles = await db
    .select({ id: roles.id, name: roles.name })
    .from(roles)
    .where(inArray(roles.name, ["Manager", "HR", "Admin"]));
  const roleByName = new Map(existingRoles.map((r) => [r.name, r.id]));

  const createdRoleRows: Array<{ id: string; name: string; isSystem: boolean }> = [];
  if (roleByName.has("Manager")) {
    ids.mgrRole = roleByName.get("Manager")!;
  } else {
    createdRoleRows.push({ id: ids.mgrRole, name: "Manager", isSystem: false });
  }
  if (roleByName.has("HR")) {
    ids.hrRole = roleByName.get("HR")!;
  } else {
    createdRoleRows.push({ id: ids.hrRole, name: "HR", isSystem: false });
  }
  if (roleByName.has("Admin")) {
    ids.adminRole = roleByName.get("Admin")!;
  } else {
    createdRoleRows.push({ id: ids.adminRole, name: "Admin", isSystem: false });
  }

  createdRoleRows.push(
    { id: ids.empRole, name: `P2Emp-${ids.empRole.slice(0, 6)}`, isSystem: false },
    { id: ids.approverOnlyRole, name: `P2Appr-${ids.approverOnlyRole.slice(0, 6)}`, isSystem: false },
    { id: ids.payerRole, name: `P2Pay-${ids.payerRole.slice(0, 6)}`, isSystem: false },
  );

  await db.insert(roles).values(createdRoleRows);
  // Save only roles we inserted for cleanup
  (globalThis as any).__p2CreatedRoleIds = createdRoleRows.map((r) => r.id);

  await db.insert(rolePermissions).values([
    { roleId: ids.approverOnlyRole, permissionId: viewPerm },
    { roleId: ids.approverOnlyRole, permissionId: approvePerm },
    { roleId: ids.approverOnlyRole, permissionId: rejectPerm },
    { roleId: ids.payerRole, permissionId: viewPerm },
    { roleId: ids.payerRole, permissionId: approvePerm },
    { roleId: ids.payerRole, permissionId: rejectPerm },
    { roleId: ids.payerRole, permissionId: payPerm },
  ]);

  const pwHash = await argon2.hash("TestPass123!");
  const tag = uuidv4().slice(0, 8);
  await db.insert(users).values([
    {
      id: ids.emp,
      name: "Alice Emp",
      email: `p2-emp-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
    {
      id: ids.inactiveMgr,
      name: "Inactive Mgr",
      email: `p2-imgr-${tag}@example.test`,
      password: pwHash,
      isActive: "Deactivated",
    },
    {
      id: ids.activeMgr,
      name: "Active Mgr",
      email: `p2-amgr-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
    {
      id: ids.hrUser,
      name: "HR Reviewer",
      email: `p2-hr-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
    {
      id: ids.approverOnly,
      name: "Approver Only",
      email: `p2-appr-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
    {
      id: ids.payer,
      name: "Finance Payer",
      email: `p2-pay-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
    {
      id: ids.inactivePayer,
      name: "Inactive Payer",
      email: `p2-ipay-${tag}@example.test`,
      password: pwHash,
      isActive: "Deactivated",
    },
    {
      id: ids.wsBPayer,
      name: "WS B Payer",
      email: `p2-bpay-${tag}@example.test`,
      password: pwHash,
      isActive: "Active",
    },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, roleId: ids.empRole, teamId: ids.team1 },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.inactiveMgr, roleId: ids.mgrRole, teamId: ids.team1 },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.hrUser, roleId: ids.hrRole },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.approverOnly, roleId: ids.approverOnlyRole },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.payer, roleId: ids.payerRole },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.inactivePayer, roleId: ids.payerRole },
    { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBPayer, roleId: ids.payerRole },
  ]);

  await db.insert(leaveTypes).values({
    id: ids.leaveType,
    workspaceId: ids.wsA,
    name: "Sick Leave",
    color: "#ef4444",
    isPaid: true,
    defaultDays: 10,
    isActive: true,
  });

  await db.insert(reimbursementExpenseTypes).values({
    id: ids.expenseType,
    workspaceId: ids.wsA,
    name: "Travel",
    isActive: true,
  });
});

beforeEach(async () => {
  await db
    .delete(emailOutbox)
    .where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(notifications)
    .where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(notificationPreferences)
    .where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(notificationUserSettings)
    .where(inArray(notificationUserSettings.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(reimbursements)
    .where(inArray(reimbursements.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(attendance)
    .where(inArray(attendance.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(leaves)
    .where(inArray(leaves.workspaceId, [ids.wsA, ids.wsB]));
});

after(async () => {
  try {
    await db
      .delete(emailOutbox)
      .where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(notifications)
      .where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(notificationPreferences)
      .where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(notificationUserSettings)
      .where(inArray(notificationUserSettings.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(activityLogs)
      .where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(reimbursements)
      .where(inArray(reimbursements.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(reimbursementExpenseTypes)
      .where(inArray(reimbursementExpenseTypes.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(attendance)
      .where(inArray(attendance.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(leaves)
      .where(inArray(leaves.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(leaveTypes)
      .where(inArray(leaveTypes.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(workspaceMembers)
      .where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(teams)
      .where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(userPermissions)
      .where(inArray(userPermissions.userId, [
        ids.emp,
        ids.inactiveMgr,
        ids.activeMgr,
        ids.hrUser,
        ids.approverOnly,
        ids.payer,
        ids.inactivePayer,
        ids.wsBPayer,
      ]));
    await db
      .delete(users)
      .where(
        inArray(users.id, [
          ids.emp,
          ids.inactiveMgr,
          ids.activeMgr,
          ids.hrUser,
          ids.approverOnly,
          ids.payer,
          ids.inactivePayer,
          ids.wsBPayer,
        ]),
      );
    const createdRoleIds: string[] = (globalThis as any).__p2CreatedRoleIds || [];
    if (createdRoleIds.length > 0) {
      await db
        .delete(rolePermissions)
        .where(inArray(rolePermissions.roleId, createdRoleIds));
      await db.delete(roles).where(inArray(roles.id, createdRoleIds));
    }
    if (createdPermIds.length > 0) {
      await db
        .delete(permissions)
        .where(inArray(permissions.id, createdPermIds));
    }
    await db
      .delete(workspaces)
      .where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

    if (created0013) {
      const down = fs.readFileSync(
        path.resolve(__dirname, "../drizzle/rollback_0013_notifications_and_preferences.sql"),
        "utf8",
      );
      for (const stmt of splitSqlStatements(down)) await db.execute(sql.raw(stmt));
    }
    if (created0012) {
      const down = fs.readFileSync(
        path.resolve(__dirname, "../drizzle/rollback_0012_email_outbox_and_cron.sql"),
        "utf8",
      );
      for (const stmt of splitSqlStatements(down)) await db.execute(sql.raw(stmt));
    }
  } finally {
    const client = (db as any).$client;
    if (client && typeof client.end === "function") {
      await client.end();
    }
  }
});

describe("Phase 2: Leave notifications", () => {
  test("createLeave skips inactive manager, notifies active HR once (no duplicate email), and preserves Hindi+emoji", async () => {
    const res = await leaveService.createLeave(
      {
        userId: ids.emp,
        leaveTypeId: ids.leaveType,
        startDate: "2027-01-10",
        endDate: "2027-01-11",
        reason: "बुखार है 🤒",
      },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const notifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.workspaceId, ids.wsA));
    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].type, "leave.requested");
    assert.equal(notifs[0].category, "hr");
    assert.equal(notifs[0].recipientId, ids.hrUser);
    assert.equal(notifs[0].actorId, ids.emp);
    assert.equal(notifs[0].entityType, "leave");
    assert.equal(notifs[0].entityId, res.leaveId);
    assert.equal(
      notifs[0].linkUrl,
      `/dashboard/leave-management?leaveId=${res.leaveId}`,
    );
    assert.match(notifs[0].body || "", /बुखार है 🤒/);

    const emails = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(emails.length, 1, "must send exactly one email (no legacy duplicate)");
    assert.equal(emails[0].kind, "leave.requested");
    assert.equal(emails[0].recipientUserId, ids.hrUser);
    assert.match(emails[0].textBody, /बुखार है 🤒/);
  });

  test("updateLeaveStatus sends leave.approved once and skips duplicate approve", async () => {
    const res = await leaveService.createLeave(
      {
        userId: ids.emp,
        leaveTypeId: ids.leaveType,
        startDate: "2027-02-01",
        endDate: "2027-02-01",
        reason: "Personal day",
      },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    await leaveService.updateLeaveStatus(
      res.leaveId,
      { status: "APPROVED", approvedById: ids.hrUser },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    // Repeat approve should NOT create a second notification or email
    await leaveService.updateLeaveStatus(
      res.leaveId,
      { status: "APPROVED", approvedById: ids.hrUser },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const approvedNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "leave.approved"),
        ),
      );
    assert.equal(approvedNotifs.length, 1);
    assert.equal(approvedNotifs[0].recipientId, ids.emp);
    assert.equal(approvedNotifs[0].linkUrl, `/dashboard/leaves?leaveId=${res.leaveId}`);
    assert.match(approvedNotifs[0].body || "", /HR Reviewer/);

    const approvedEmails = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.kind, "leave.approved"),
        ),
      );
    assert.equal(approvedEmails.length, 1);
  });

  test("updateLeaveStatus sends leave.rejected and honors digest preference; resubmission re-notifies approver", async () => {
    await notificationService.updatePreferences(ids.wsA, ids.emp, {
      preferences: [
        { type: "leave.rejected", inAppEnabled: true, emailMode: "digest" },
      ],
    });

    const res = await leaveService.createLeave(
      {
        userId: ids.emp,
        leaveTypeId: ids.leaveType,
        startDate: "2027-03-01",
        endDate: "2027-03-02",
        reason: "Trip",
      },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    await leaveService.updateLeaveStatus(
      res.leaveId,
      { status: "REJECTED", approvedById: ids.hrUser },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const rejectedNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "leave.rejected"),
        ),
      );
    assert.equal(rejectedNotifs.length, 1);
    assert.equal(rejectedNotifs[0].digestSentAt, null, "queued for digest");

    const rejectedEmails = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.kind, "leave.rejected"),
        ),
      );
    assert.equal(rejectedEmails.length, 0, "digest mode must not send immediate email");

    // Resubmitting rejected leave should notify approver again
    await leaveService.createLeave(
      {
        userId: ids.emp,
        leaveTypeId: ids.leaveType,
        startDate: "2027-03-01",
        endDate: "2027-03-02",
        reason: "Updated trip dates",
      },
      ids.wsA,
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const reqNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "leave.requested"),
        ),
      );
    assert.equal(reqNotifs.length, 2);
  });

  test("findApprover prefers active team manager over HR and excludes requester", async () => {
    const activeMgrMemId = uuidv4();
    await db.insert(workspaceMembers).values({
      id: activeMgrMemId,
      workspaceId: ids.wsA,
      userId: ids.activeMgr,
      roleId: ids.mgrRole,
      teamId: ids.team1,
    });
    try {
      await leaveService.createLeave(
        {
          userId: ids.emp,
          leaveTypeId: ids.leaveType,
          startDate: "2027-04-05",
          endDate: "2027-04-05",
          reason: "Dentist",
        },
        ids.wsA,
        "127.0.0.1",
      );
      await waitForAsyncDispatch();

      const reqNotifs = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.type, "leave.requested"),
          ),
        );
      assert.equal(reqNotifs.length, 1);
      assert.equal(reqNotifs[0].recipientId, ids.activeMgr);

      // Manager submitting their own leave must NOT notify themselves (goes to HR)
      await leaveService.createLeave(
        {
          userId: ids.activeMgr,
          leaveTypeId: ids.leaveType,
          startDate: "2027-04-06",
          endDate: "2027-04-06",
          reason: "Errand",
        },
        ids.wsA,
        "127.0.0.1",
      );
      await waitForAsyncDispatch();

      const mgrOwnNotifs = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.type, "leave.requested"),
            eq(notifications.actorId, ids.activeMgr),
          ),
        );
      assert.equal(mgrOwnNotifs.length, 1);
      assert.equal(mgrOwnNotifs[0].recipientId, ids.hrUser);
    } finally {
      await db
        .delete(workspaceMembers)
        .where(eq(workspaceMembers.id, activeMgrMemId));
    }
  });
});

describe("Phase 2: Reimbursement notifications", () => {
  test("create -> approve -> pay replaces legacy emails with single notifications, excludes secrets, preserves Hindi+emoji", async () => {
    const claim = await reimbursementService.createReimbursement(
      ids.emp,
      ids.wsA,
      {
        title: "क्लाइंट डिनर 🍽️",
        description: "Client dinner receipt",
        expenseTypeId: ids.expenseType,
        amount: 1250.5,
        currency: "INR",
        expenseDate: "2026-12-20",
        paymentMethod: "BANK",
        bankDetails: {
          accountHolderName: "Alice Emp",
          bankName: "Secret Bank",
          accountNumber: "9999888877776666",
          ifsc: "SECR0001234",
        },
      },
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    // 1. Employee confirmation + active reimbursements.pay member ONLY
    const submitNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.workspaceId, ids.wsA));
    assert.equal(submitNotifs.length, 2, "only employee confirmation + active payer");

    const empConfirm = submitNotifs.find((n) => n.type === "reimbursement.submitted");
    const payerReq = submitNotifs.find((n) => n.type === "reimbursement.requested");
    assert.ok(empConfirm, "employee confirmation notification exists");
    assert.ok(payerReq, "payer requested notification exists");
    assert.equal(empConfirm.recipientId, ids.emp);
    assert.equal(empConfirm.linkUrl, `/dashboard/claim-reimbursement?claimId=${claim.id}`);
    assert.equal(payerReq.recipientId, ids.payer);
    assert.equal(payerReq.linkUrl, `/dashboard/reimbursment-management?claimId=${claim.id}`);
    assert.match(empConfirm.body || "", /क्लाइंट डिनर 🍽️/);
    assert.match(payerReq.body || "", /क्लाइंट डिनर 🍽️/);

    // Ensure sensitive bank fields never appear in notifications or emails
    for (const n of submitNotifs) {
      assert.doesNotMatch(n.body || "", /9999888877776666|SECR0001234/);
    }

    const submitEmails = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(submitEmails.length, 2, "exactly 2 emails (no legacy duplicates)");
    for (const m of submitEmails) {
      assert.doesNotMatch(m.htmlBody, /9999888877776666|SECR0001234/);
      assert.doesNotMatch(m.textBody, /9999888877776666|SECR0001234/);
    }
    assert.deepEqual(
      submitEmails.map((m) => `${m.kind}:${m.recipientUserId}`).sort(),
      [
        `reimbursement.requested:${ids.payer}`,
        `reimbursement.submitted:${ids.emp}`,
      ].sort(),
    );

    // 2. Approve
    await reimbursementService.updateReimbursementStatus(
      claim.id,
      ids.wsA,
      ids.approverOnly,
      { status: "APPROVED" },
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const approvedNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "reimbursement.approved"),
        ),
      );
    assert.equal(approvedNotifs.length, 1);
    assert.equal(approvedNotifs[0].recipientId, ids.emp);
    assert.match(approvedNotifs[0].body || "", /Approver Only/);

    const approvedEmails = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.kind, "reimbursement.approved"),
        ),
      );
    assert.equal(approvedEmails.length, 1);

    // 3. Mark as paid
    await reimbursementService.markReimbursementAsPaid(
      claim.id,
      ids.wsA,
      ids.payer,
      { paymentReference: "UTR-123456", paymentNotes: "Paid via NEFT ✅" },
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const paidNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "reimbursement.paid"),
        ),
      );
    assert.equal(paidNotifs.length, 1);
    assert.equal(paidNotifs[0].recipientId, ids.emp);
    assert.match(paidNotifs[0].body || "", /UTR-123456/);
    assert.match(paidNotifs[0].body || "", /Paid via NEFT ✅/);

    const paidEmails = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.kind, "reimbursement.paid"),
        ),
      );
    assert.equal(paidEmails.length, 1);
  });

  test("reject reimbursement sends reimbursement.rejected and respects off preference", async () => {
    const claim = await reimbursementService.createReimbursement(
      ids.emp,
      ids.wsA,
      {
        title: "Cab fare",
        description: "Airport ride",
        expenseTypeId: ids.expenseType,
        amount: 500,
        currency: "INR",
        expenseDate: "2026-12-21",
        paymentMethod: "UPI",
        upiId: "alice@secretupi",
      },
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    await notificationService.updatePreferences(ids.wsA, ids.emp, {
      preferences: [
        { type: "reimbursement.rejected", inAppEnabled: true, emailMode: "off" },
      ],
    });

    await reimbursementService.updateReimbursementStatus(
      claim.id,
      ids.wsA,
      ids.approverOnly,
      { status: "REJECTED", rejectionReason: "रसीद स्पष्ट नहीं है ❌" },
      "127.0.0.1",
    );
    await waitForAsyncDispatch();

    const rejectedNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.type, "reimbursement.rejected"),
        ),
      );
    assert.equal(rejectedNotifs.length, 1);
    assert.match(rejectedNotifs[0].body || "", /रसीद स्पष्ट नहीं है ❌/);

    const rejectedEmails = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.kind, "reimbursement.rejected"),
        ),
      );
    assert.equal(rejectedEmails.length, 0, "off mode must not send email");
  });
});

describe("Migrations 0012 and 0013 against latin1_swedish_ci users.id / workspaces.id", () => {
  test("creates FKs cleanly, keeps text utf8mb4, round-trips Hindi+emoji, and rolls back cleanly", async () => {
    const dbUrl = new URL(process.env.DATABASE_URL!);
    const prefix = `p2mig_${uuidv4().replace(/-/g, "").slice(0, 8)}_`;
    const tWs = `${prefix}workspaces`;
    const tUsers = `${prefix}users`;
    const tOutbox = `${prefix}email_outbox`;
    const tCron = `${prefix}cron_locks`;
    const tNotifs = `${prefix}notifications`;
    const tPrefs = `${prefix}notification_preferences`;
    const tSettings = `${prefix}notification_user_settings`;

    const rewriteSql = (raw: string): string =>
      raw
        .replace(/`workspaces`/g, `\`${tWs}\``)
        .replace(/`users`/g, `\`${tUsers}\``)
        .replace(/`email_outbox`/g, `\`${tOutbox}\``)
        .replace(/`cron_locks`/g, `\`${tCron}\``)
        .replace(/`notifications`/g, `\`${tNotifs}\``)
        .replace(/`notification_preferences`/g, `\`${tPrefs}\``)
        .replace(/`notification_user_settings`/g, `\`${tSettings}\``)
        .replace(/`fk_email_outbox_/g, `\`fk_${prefix}outbox_`)
        .replace(/`fk_notifications_/g, `\`fk_${prefix}notifs_`)
        .replace(/`fk_notif_prefs_/g, `\`fk_${prefix}prefs_`)
        .replace(/`fk_notif_settings_/g, `\`fk_${prefix}settings_`);

    const adminConn = await mysql.createConnection({
      host: dbUrl.hostname,
      port: dbUrl.port ? Number(dbUrl.port) : 3306,
      user: decodeURIComponent(dbUrl.username),
      password: decodeURIComponent(dbUrl.password),
      database: dbUrl.pathname.replace(/^\//, ""),
      multipleStatements: false,
    });

    try {
      const currentDb = dbUrl.pathname.replace(/^\//, "");

      // Mimic live latin1_swedish_ci users.id and workspaces.id using disposable prefixed tables
      await adminConn.query(`
        CREATE TABLE \`${tWs}\` (
          \`id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          \`name\` varchar(255) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
      `);
      await adminConn.query(`
        CREATE TABLE \`${tUsers}\` (
          \`id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          \`email\` varchar(255) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          \`name\` varchar(150) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
      `);

      const up0012 = rewriteSql(
        fs.readFileSync(
          path.resolve(__dirname, "../drizzle/0012_email_outbox_and_cron.sql"),
          "utf8",
        ),
      );
      const up0013 = rewriteSql(
        fs.readFileSync(
          path.resolve(__dirname, "../drizzle/0013_notifications_and_preferences.sql"),
          "utf8",
        ),
      );

      for (const stmt of splitSqlStatements(up0012)) {
        await adminConn.query(stmt);
      }
      for (const stmt of splitSqlStatements(up0013)) {
        await adminConn.query(stmt);
      }

      const [cols] = (await adminConn.query(
        `SELECT TABLE_NAME, COLUMN_NAME, CHARACTER_SET_NAME, COLLATION_NAME
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = ?
           AND TABLE_NAME IN (?, ?, ?, ?, ?)
           AND CHARACTER_SET_NAME IS NOT NULL`,
        [currentDb, tOutbox, tCron, tNotifs, tPrefs, tSettings],
      )) as any;

      const colMap = new Map<string, { charset: string; collation: string }>();
      for (const row of cols) {
        const logicalTable = String(row.TABLE_NAME).slice(prefix.length);
        colMap.set(`${logicalTable}.${row.COLUMN_NAME}`, {
          charset: row.CHARACTER_SET_NAME,
          collation: row.COLLATION_NAME,
        });
      }

      // FK columns linking to users.id / workspaces.id MUST be latin1_swedish_ci
      const fkCols = [
        "email_outbox.workspace_id",
        "email_outbox.sender_id",
        "email_outbox.recipient_user_id",
        "notifications.workspace_id",
        "notifications.recipient_id",
        "notifications.actor_id",
        "notification_preferences.workspace_id",
        "notification_preferences.user_id",
        "notification_user_settings.workspace_id",
        "notification_user_settings.user_id",
      ];
      for (const fk of fkCols) {
        assert.deepEqual(
          colMap.get(fk),
          { charset: "latin1", collation: "latin1_swedish_ci" },
          `${fk} must match latin1_swedish_ci`,
        );
      }

      // Text columns MUST stay utf8mb4_unicode_ci
      const utf8Cols = [
        "email_outbox.subject",
        "email_outbox.html_body",
        "email_outbox.text_body",
        "email_outbox.recipient_name",
        "email_outbox.last_error",
        "notifications.title",
        "notifications.body",
        "notifications.link_url",
        "notifications.dedupe_key",
        "notification_preferences.type",
        "cron_locks.job_name",
      ];
      for (const col of utf8Cols) {
        assert.deepEqual(
          colMap.get(col),
          { charset: "utf8mb4", collation: "utf8mb4_unicode_ci" },
          `${col} must stay utf8mb4_unicode_ci`,
        );
      }

      // Round-trip JOIN + Hindi/emoji insert
      const wsId = uuidv4();
      const userId = uuidv4();
      const notifId = uuidv4();
      const outboxId = uuidv4();
      await adminConn.query("SET NAMES utf8mb4");
      await adminConn.execute(
        `INSERT INTO \`${tWs}\` (id, name) VALUES (?, ?)`,
        [wsId, "Acme"],
      );
      await adminConn.execute(
        `INSERT INTO \`${tUsers}\` (id, email, name) VALUES (?, ?, ?)`,
        [userId, "test@example.com", "Alice"],
      );
      await adminConn.execute(
        `INSERT INTO \`${tNotifs}\` (id, workspace_id, recipient_id, actor_id, type, category, title, body)
         VALUES (?, ?, ?, ?, 'leave.requested', 'hr', ?, ?)`,
        [notifId, wsId, userId, userId, "छुट्टी अनुरोध 🌴", "कृपया स्वीकार करें ✅"],
      );
      await adminConn.execute(
        `INSERT INTO \`${tOutbox}\` (id, workspace_id, sender_id, recipient_user_id, recipient_email, kind, subject, html_body, text_body)
         VALUES (?, ?, ?, ?, 'test@example.com', 'leave.requested', ?, ?, ?)`,
        [outboxId, wsId, userId, userId, "नमस्ते 🎉", "<p>नमस्ते 🎉</p>", "नमस्ते 🎉"],
      );

      const [joinedNotifs] = (await adminConn.execute(
        `SELECT n.title, n.body, u.name FROM \`${tNotifs}\` n INNER JOIN \`${tUsers}\` u ON n.recipient_id = u.id WHERE n.id = ?`,
        [notifId],
      )) as any;
      assert.equal(joinedNotifs[0].title, "छुट्टी अनुरोध 🌴");
      assert.equal(joinedNotifs[0].body, "कृपया स्वीकार करें ✅");
      assert.equal(joinedNotifs[0].name, "Alice");

      const [joinedOutbox] = (await adminConn.execute(
        `SELECT o.subject, o.text_body, w.name FROM \`${tOutbox}\` o INNER JOIN \`${tWs}\` w ON o.workspace_id = w.id WHERE o.id = ?`,
        [outboxId],
      )) as any;
      assert.equal(joinedOutbox[0].subject, "नमस्ते 🎉");
      assert.equal(joinedOutbox[0].text_body, "नमस्ते 🎉");

      // Rollback cleanly using real rollback SQL files
      const down0013 = rewriteSql(
        fs.readFileSync(
          path.resolve(__dirname, "../drizzle/rollback_0013_notifications_and_preferences.sql"),
          "utf8",
        ),
      );
      const down0012 = rewriteSql(
        fs.readFileSync(
          path.resolve(__dirname, "../drizzle/rollback_0012_email_outbox_and_cron.sql"),
          "utf8",
        ),
      );
      for (const stmt of splitSqlStatements(down0013)) {
        await adminConn.query(stmt);
      }
      for (const stmt of splitSqlStatements(down0012)) {
        await adminConn.query(stmt);
      }

      // Verify rollback removed all 5 migration tables
      const [remaining] = (await adminConn.query(
        `SELECT TABLE_NAME FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (?, ?, ?, ?, ?)`,
        [currentDb, tOutbox, tCron, tNotifs, tPrefs, tSettings],
      )) as any;
      assert.equal(remaining.length, 0, "rollback must drop all 5 migration tables");
    } finally {
      try {
        for (const tbl of [tPrefs, tSettings, tNotifs, tOutbox, tCron, tUsers, tWs]) {
          await adminConn.query(`DROP TABLE IF EXISTS \`${tbl}\``);
        }
      } finally {
        await adminConn.end();
      }
    }
  });
});
