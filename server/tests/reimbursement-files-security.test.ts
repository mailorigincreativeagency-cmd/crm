import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { eq, inArray } from "drizzle-orm";

// Isolated temp storage dir BEFORE importing app/services
const tmpReimbDir = path.join(os.tmpdir(), `taskflow-reimb-sec-${uuidv4()}`);
process.env.REIMBURSEMENTS_DIR = tmpReimbDir;
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import { config } from "../src/config/index";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  reimbursementExpenseTypes,
  reimbursements,
  reimbursementPaymentDetails,
  reimbursementAttachments,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { ReimbursementService } from "../src/modules/reimbursements/reimbursement.service";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const FAKE_PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", "ascii");

let server: http.Server;
let baseUrl = "";

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  ownerA: uuidv4(),
  otherEmpA: uuidv4(),
  adminA: uuidv4(),
  adminB: uuidv4(),
  empRole: uuidv4(),
  adminRole: uuidv4(),
  expTypeA: uuidv4(),
  claimA: uuidv4(),
  attReceiptA: uuidv4(),
  payDetailsA: uuidv4(),
};

const tokens = {
  ownerA: "",
  ownerARefresh: "",
  otherEmpA: "",
  adminA: "",
  adminB: "",
};

const files = {
  receipt: `receipt-${uuidv4()}.pdf`,
  qr: `qr-${uuidv4()}.png`,
  orphan: `orphan-${uuidv4()}.png`,
};

const createdPermIds: string[] = [];

async function ensurePerm(name: string): Promise<string> {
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
    module: "reimbursements",
  });
  createdPermIds.push(id);
  return id;
}

before(async () => {
  await fs.mkdir(tmpReimbDir, { recursive: true });
  await fs.writeFile(path.join(tmpReimbDir, files.receipt), FAKE_PDF);
  await fs.writeFile(path.join(tmpReimbDir, files.qr), VALID_PNG);
  await fs.writeFile(path.join(tmpReimbDir, files.orphan), VALID_PNG);

  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Reimb Sec WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Reimb Sec WS B", timezone: "UTC" },
  ]);

  const viewPerm = await ensurePerm("reimbursements.view");
  const createPerm = await ensurePerm("reimbursements.create");
  const approvePerm = await ensurePerm("reimbursements.approve");
  const rejectPerm = await ensurePerm("reimbursements.reject");
  const payPerm = await ensurePerm("reimbursements.pay");

  await db.insert(roles).values([
    { id: ids.empRole, name: `ReimbEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
    { id: ids.adminRole, name: `ReimbAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.empRole, permissionId: viewPerm },
    { roleId: ids.empRole, permissionId: createPerm },
    { roleId: ids.adminRole, permissionId: viewPerm },
    { roleId: ids.adminRole, permissionId: createPerm },
    { roleId: ids.adminRole, permissionId: approvePerm },
    { roleId: ids.adminRole, permissionId: rejectPerm },
    { roleId: ids.adminRole, permissionId: payPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  const ownerTok = generateTokens({
    userId: ids.ownerA,
    email: `owner-${ids.ownerA.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.empRole,
  });
  tokens.ownerA = ownerTok.accessToken;
  tokens.ownerARefresh = ownerTok.refreshToken;
  const ownerRefreshHash = await argon2.hash(ownerTok.refreshToken);

  tokens.otherEmpA = generateTokens({
    userId: ids.otherEmpA,
    email: `other-${ids.otherEmpA.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.empRole,
  }).accessToken;

  tokens.adminA = generateTokens({
    userId: ids.adminA,
    email: `adma-${ids.adminA.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.adminRole,
  }).accessToken;

  tokens.adminB = generateTokens({
    userId: ids.adminB,
    email: `admb-${ids.adminB.slice(0, 6)}@test.local`,
    workspaceId: ids.wsB,
    roleId: ids.adminRole,
  }).accessToken;

  await db.insert(users).values([
    {
      id: ids.ownerA,
      email: `owner-${ids.ownerA.slice(0, 6)}@test.local`,
      name: "Owner A",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
      refreshToken: ownerRefreshHash,
    },
    {
      id: ids.otherEmpA,
      email: `other-${ids.otherEmpA.slice(0, 6)}@test.local`,
      name: "Other Emp A",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.adminA,
      email: `adma-${ids.adminA.slice(0, 6)}@test.local`,
      name: "Admin A",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.adminB,
      email: `admb-${ids.adminB.slice(0, 6)}@test.local`,
      name: "Admin B",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.ownerA, workspaceId: ids.wsA, roleId: ids.empRole },
    { id: uuidv4(), userId: ids.otherEmpA, workspaceId: ids.wsA, roleId: ids.empRole },
    { id: uuidv4(), userId: ids.adminA, workspaceId: ids.wsA, roleId: ids.adminRole },
    { id: uuidv4(), userId: ids.adminB, workspaceId: ids.wsB, roleId: ids.adminRole },
  ]);

  await db.insert(reimbursementExpenseTypes).values({
    id: ids.expTypeA,
    workspaceId: ids.wsA,
    name: "Travel Test",
    isActive: true,
  });

  await db.insert(reimbursements).values({
    id: ids.claimA,
    workspaceId: ids.wsA,
    employeeId: ids.ownerA,
    claimNumber: `TEST-${ids.claimA.slice(0, 8)}`,
    expenseTypeId: ids.expTypeA,
    title: "Flight Ticket",
    description: "Client visit",
    amount: "1500.00",
    currency: "INR",
    expenseDate: "2026-12-01",
    paymentMethod: "QR",
    status: "PENDING",
  });

  // Legacy full public URL stored in DB (verifies backward compatibility!)
  await db.insert(reimbursementPaymentDetails).values({
    id: ids.payDetailsA,
    reimbursementId: ids.claimA,
    qrCodeUrl: `https://taskflowapi.origincreativeagency.com/uploads/reimbursements/${files.qr}`,
  });

  await db.insert(reimbursementAttachments).values({
    id: ids.attReceiptA,
    reimbursementId: ids.claimA,
    uploadedById: ids.ownerA,
    name: "flight.pdf",
    storageKey: `reimbursements/${files.receipt}`,
    url: `https://taskflowapi.origincreativeagency.com/uploads/reimbursements/${files.receipt}`,
    mimeType: "application/pdf",
    sizeBytes: FAKE_PDF.length,
    attachmentType: "RECEIPT",
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));

  await db.delete(reimbursementAttachments).where(eq(reimbursementAttachments.reimbursementId, ids.claimA));
  await db.delete(reimbursementPaymentDetails).where(eq(reimbursementPaymentDetails.reimbursementId, ids.claimA));
  await db.delete(reimbursements).where(eq(reimbursements.id, ids.claimA));
  await db.delete(reimbursementExpenseTypes).where(eq(reimbursementExpenseTypes.id, ids.expTypeA));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(users).where(inArray(users.id, [ids.ownerA, ids.otherEmpA, ids.adminA, ids.adminB]));
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.empRole, ids.adminRole]));
  await db.delete(roles).where(inArray(roles.id, [ids.empRole, ids.adminRole]));
  if (createdPermIds.length > 0) {
    await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
  }
  await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

  await fs.rm(tmpReimbDir, { recursive: true, force: true });
  await (db as any).$client?.end?.();
});

describe("Protected Reimbursement File Access & Anti-Hijack Checks", () => {
  test("blocks unauthenticated access on both API and legacy routes (401)", async () => {
    for (const url of [
      `/api/reimbursements/files/${files.receipt}`,
      `/uploads/reimbursements/${files.receipt}`,
      `/api/reimbursements/files/${files.qr}`,
      `/uploads/reimbursements/${files.qr}`,
    ]) {
      const res = await fetch(`${baseUrl}${url}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${url}`);
    }
  });

  test("owner can view receipt & standalone QR via API route and legacy route (Bearer + refreshToken cookie)", async () => {
    for (const url of [
      `/api/reimbursements/files/${files.receipt}`,
      `/uploads/reimbursements/${files.receipt}`,
    ]) {
      const res = await fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${tokens.ownerA}` },
      });
      assert.equal(res.status, 200, `Owner should view ${url}`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("cache-control"), "private, no-store");
      assert.equal(res.headers.get("content-type"), "application/pdf");
    }

    const qrRes = await fetch(`${baseUrl}/api/reimbursements/files/${files.qr}`, {
      headers: { Authorization: `Bearer ${tokens.ownerA}` },
    });
    assert.equal(qrRes.status, 200);
    assert.equal(qrRes.headers.get("content-type"), "image/png");

    // Valid refreshToken cookie allows owner to open legacy /uploads/reimbursements/:filename
    const cookieRes = await fetch(`${baseUrl}/uploads/reimbursements/${files.qr}`, {
      headers: { Cookie: `refreshToken=${tokens.ownerARefresh}` },
    });
    assert.equal(cookieRes.status, 200);

    // Expired refreshToken cookie rejected
    const expired = jwt.sign({ userId: ids.ownerA }, config.jwt.refreshSecret, { expiresIn: -10 });
    const expiredRes = await fetch(`${baseUrl}/uploads/reimbursements/${files.qr}`, {
      headers: { Cookie: `refreshToken=${expired}` },
    });
    assert.equal(expiredRes.status, 401);

    // refreshToken cookie cannot authorize unrelated endpoints
    const misuse = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Cookie: `refreshToken=${tokens.ownerARefresh}` },
    });
    assert.equal(misuse.status, 401);
  });

  test("another employee in same workspace is denied (403) on both receipt and QR", async () => {
    for (const url of [
      `/api/reimbursements/files/${files.receipt}`,
      `/uploads/reimbursements/${files.receipt}`,
      `/api/reimbursements/files/${files.qr}`,
      `/uploads/reimbursements/${files.qr}`,
    ]) {
      const res = await fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${tokens.otherEmpA}` },
      });
      assert.equal(res.status, 403, `Other employee should be 403 on ${url}`);
    }
  });

  test("admin in same workspace is allowed (200); admin in different workspace is denied (403)", async () => {
    for (const url of [
      `/api/reimbursements/files/${files.receipt}`,
      `/uploads/reimbursements/${files.receipt}`,
      `/api/reimbursements/files/${files.qr}`,
      `/uploads/reimbursements/${files.qr}`,
    ]) {
      const sameWs = await fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${tokens.adminA}` },
      });
      assert.equal(sameWs.status, 200, `Same-workspace admin should be 200 on ${url}`);

      const otherWs = await fetch(`${baseUrl}${url}`, {
        headers: { Authorization: `Bearer ${tokens.adminB}` },
      });
      assert.equal(otherWs.status, 403, `Cross-workspace admin should be 403 on ${url}`);
    }
  });

  test("detail API rewrites legacy URLs to /api/reimbursements/files/<filename>", async () => {
    const res = await fetch(`${baseUrl}/api/reimbursements/${ids.claimA}`, {
      headers: { Authorization: `Bearer ${tokens.ownerA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.qrCodeUrl, `/api/reimbursements/files/${files.qr}`);
    assert.equal(body.data.attachments[0].url, `/api/reimbursements/files/${files.receipt}`);
  });

  test("blocks path traversal and untracked orphaned disk files (404)", async () => {
    const traversal = await fetch(`${baseUrl}/api/reimbursements/files/%2e%2e%2fsecret.txt`, {
      headers: { Authorization: `Bearer ${tokens.adminA}` },
    });
    assert.equal(traversal.status, 404);

    const orphan = await fetch(`${baseUrl}/api/reimbursements/files/${files.orphan}`, {
      headers: { Authorization: `Bearer ${tokens.adminA}` },
    });
    assert.equal(orphan.status, 404);
  });

  test("rejects client-supplied qrCodeUrl / storageKey / attachments attack on create claim", async () => {
    // 1. Multipart attack attempting to attach Owner A's receipt & QR via body fields
    const form = new FormData();
    form.append("title", "Hijack Attempt");
    form.append("description", "Trying to steal file");
    form.append("expenseTypeId", ids.expTypeA);
    form.append("amount", "100");
    form.append("currency", "INR");
    form.append("expenseDate", "2026-12-01");
    form.append("paymentMethod", "QR");
    form.append("qrCodeUrl", `/uploads/reimbursements/${files.qr}`);
    const mpRes = await fetch(`${baseUrl}/api/reimbursements`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.otherEmpA}`, "x-workspace-id": ids.wsA },
      body: form,
    });
    assert.equal(mpRes.status, 400);

    // 2. Multipart attack attempting to inject storageKey
    const form2 = new FormData();
    form2.append("title", "Hijack StorageKey");
    form2.append("description", "Trying to steal file");
    form2.append("expenseTypeId", ids.expTypeA);
    form2.append("amount", "100");
    form2.append("currency", "INR");
    form2.append("expenseDate", "2026-12-01");
    form2.append("paymentMethod", "UPI");
    form2.append("upiId", "attacker@upi");
    form2.append("storageKey", `reimbursements/${files.receipt}`);
    const mpRes2 = await fetch(`${baseUrl}/api/reimbursements`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.otherEmpA}`, "x-workspace-id": ids.wsA },
      body: form2,
    });
    assert.equal(mpRes2.status, 400);

    // 3. Service-layer defense-in-depth rejects reusing Owner A's storageKey and standalone qrCodeUrl
    const svc = new ReimbursementService();
    await assert.rejects(
      () =>
        svc.createReimbursement(ids.otherEmpA, ids.wsA, {
          title: "Svc Hijack Receipt",
          description: "desc",
          expenseTypeId: ids.expTypeA,
          amount: "50",
          currency: "INR",
          expenseDate: "2026-12-01",
          paymentMethod: "UPI",
          upiId: "a@upi",
          attachments: [
            {
              name: "stolen.pdf",
              storageKey: `reimbursements/${files.receipt}`,
              url: `/api/reimbursements/files/${files.receipt}`,
              mimeType: "application/pdf",
              sizeBytes: 10,
            },
          ],
        }),
      /already belongs to an existing reimbursement claim/i,
    );

    await assert.rejects(
      () =>
        svc.createReimbursement(ids.otherEmpA, ids.wsA, {
          title: "Svc Hijack QR",
          description: "desc",
          expenseTypeId: ids.expTypeA,
          amount: "50",
          currency: "INR",
          expenseDate: "2026-12-01",
          paymentMethod: "QR",
          qrCodeUrl: `/uploads/reimbursements/${files.qr}`,
          attachments: [
            {
              name: "new.png",
              storageKey: `reimbursements/brand-new-${uuidv4()}.png`,
              url: `/api/reimbursements/files/brand-new.png`,
              mimeType: "image/png",
              sizeBytes: 10,
              attachmentType: "QR_CODE",
            },
          ],
        }),
      /already belongs to an existing reimbursement claim/i,
    );

    // Verify attacker STILL cannot access Owner A's files after rejected attacks
    const stillBlocked = await fetch(`${baseUrl}/api/reimbursements/files/${files.receipt}`, {
      headers: { Authorization: `Bearer ${tokens.otherEmpA}` },
    });
    assert.equal(stillBlocked.status, 403);
  });

  test("revoked refreshToken cookie is rejected (401)", async () => {
    await db.update(users).set({ refreshToken: null }).where(eq(users.id, ids.ownerA));
    const res = await fetch(`${baseUrl}/uploads/reimbursements/${files.qr}`, {
      headers: { Cookie: `refreshToken=${tokens.ownerARefresh}` },
    });
    assert.equal(res.status, 401);
  });
});
