import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import path from "path";
import os from "os";
import http from "http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";

// Safety check: refuse to run unless pointed at a dedicated test database
const dbUrl = process.env.DATABASE_URL || "";
if (!dbUrl || !/test/i.test(dbUrl)) {
  throw new Error(
    "Refusing to run tests: DATABASE_URL must point to a dedicated test database (name containing 'test').",
  );
}

// Isolated temp avatar storage dir
const tmpAvatarsDir = path.join(os.tmpdir(), `origin-crm-avatars-test-${uuidv4()}`);
process.env.AVATARS_DIR = tmpAvatarsDir;
process.env.SMTP_HOST ||= "smtp.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_SECURE ||= "true";
process.env.SMTP_USER ||= "test@example.test";
process.env.SMTP_PASS ||= "dummy-smtp-test-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";
process.env.MAIL_FROM_NAME ||= "Origin CRM Test";
process.env.MAIL_SEND_DELAY_MS ||= "0";
process.env.MAIL_MAX_PER_HOUR ||= "100";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  workspaceMembers,
  tasks,
  taskAssignees,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { config } from "../src/config";
import {
  AVATAR_FILENAME_REGEX,
  detectImageType,
  extractManagedAvatarFilename,
  resolveSafeAvatarPath,
} from "../src/modules/users/avatar.service";

// Minimal valid magic-byte payloads
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
]);
const VALID_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);
const SVG_PAYLOAD = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

let server: http.Server;
let baseUrl = "";
let fixtureReimbFile = "";
const reimbDir = path.join(process.cwd(), "uploads", "reimbursements");

const ids = {
  roleId: "",
  wsA: "",
  wsB: "",
  userA: "", // Alex Smith #1 (wsA)
  userB: "", // Alex Smith #2 (wsA) — same name!
  userC: "", // Outsider (wsB)
  taskId: "",
};

let tokenA = "";
let tokenB = "";
let tokenC = "";
let refreshA = "";
let refreshB = "";

async function uploadAvatar(token: string, data: Buffer, filename: string, mime: string) {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(data)], { type: mime });
  form.append("avatar", blob, filename);
  const res = await fetch(`${baseUrl}/api/users/me/avatar`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  await fs.mkdir(tmpAvatarsDir, { recursive: true });
  await fs.mkdir(reimbDir, { recursive: true });
  fixtureReimbFile = `avatar-test-reimb-${uuidv4()}.txt`;
  await fs.writeFile(path.join(reimbDir, fixtureReimbFile), "reimbursement fixture ok");

  const pwHash = await argon2.hash("TestPass123!");

  const [existingRole] = await db.select().from(roles).limit(1);
  if (existingRole) {
    ids.roleId = existingRole.id;
  } else {
    ids.roleId = uuidv4();
    await db.insert(roles).values({ id: ids.roleId, name: "TestEmployee", isSystem: false });
  }

  ids.wsA = uuidv4();
  ids.wsB = uuidv4();
  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Avatar Test Co A", timezone: "UTC" },
    { id: ids.wsB, name: "Avatar Test Co B", timezone: "UTC" },
  ]);

  ids.userA = uuidv4();
  ids.userB = uuidv4();
  ids.userC = uuidv4();

  const tA = generateTokens({ userId: ids.userA, email: `a-${ids.userA}@test.local`, workspaceId: ids.wsA, roleId: ids.roleId });
  const tB = generateTokens({ userId: ids.userB, email: `b-${ids.userB}@test.local`, workspaceId: ids.wsA, roleId: ids.roleId });
  const tC = generateTokens({ userId: ids.userC, email: `c-${ids.userC}@test.local`, workspaceId: ids.wsB, roleId: ids.roleId });
  tokenA = tA.accessToken;
  tokenB = tB.accessToken;
  tokenC = tC.accessToken;
  refreshA = tA.refreshToken;
  refreshB = tB.refreshToken;

  await db.insert(users).values([
    {
      id: ids.userA,
      name: "Alex Smith",
      email: `a-${ids.userA}@test.local`,
      password: pwHash,
      isActive: "Active",
      emailVerified: true,
      refreshToken: await argon2.hash(refreshA),
    },
    {
      id: ids.userB,
      name: "Alex Smith", // Intentional duplicate name
      email: `b-${ids.userB}@test.local`,
      password: pwHash,
      isActive: "Active",
      emailVerified: true,
      refreshToken: await argon2.hash(refreshB),
    },
    {
      id: ids.userC,
      name: "Outsider User",
      email: `c-${ids.userC}@test.local`,
      password: pwHash,
      isActive: "Active",
      emailVerified: true,
      refreshToken: await argon2.hash(tC.refreshToken),
    },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.userA, workspaceId: ids.wsA, roleId: ids.roleId },
    { id: uuidv4(), userId: ids.userB, workspaceId: ids.wsA, roleId: ids.roleId },
    { id: uuidv4(), userId: ids.userC, workspaceId: ids.wsB, roleId: ids.roleId },
  ]);

  ids.taskId = uuidv4();
  await db.insert(tasks).values({
    id: ids.taskId,
    workspaceId: ids.wsA,
    title: "Duplicate Name Assignee Task",
    priority: "MEDIUM",
    status: "TODO",
    dueDate: new Date(),
    createdById: ids.userA,
  });
  await db.insert(taskAssignees).values([
    { id: uuidv4(), taskId: ids.taskId, userId: ids.userA },
    { id: uuidv4(), taskId: ids.taskId, userId: ids.userB },
  ]);

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const addr = server.address() as any;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.delete(tasks).where(eq(tasks.id, ids.taskId));
  await db.delete(workspaces).where(eq(workspaces.id, ids.wsA));
  await db.delete(workspaces).where(eq(workspaces.id, ids.wsB));
  await db.delete(users).where(eq(users.id, ids.userA));
  await db.delete(users).where(eq(users.id, ids.userB));
  await db.delete(users).where(eq(users.id, ids.userC));
  await fs.rm(tmpAvatarsDir, { recursive: true, force: true });
  await fs.unlink(path.join(reimbDir, fixtureReimbFile)).catch(() => {});
});

describe("Avatar Upload, Auth, Isolation & Assignee Mapping", () => {
  test("magic-byte detection accepts JPG/PNG/WebP and rejects SVG/invalid", () => {
    assert.deepEqual(detectImageType(VALID_JPG), { ext: "jpg", contentType: "image/jpeg" });
    assert.deepEqual(detectImageType(VALID_PNG), { ext: "png", contentType: "image/png" });
    assert.deepEqual(detectImageType(VALID_WEBP), { ext: "webp", contentType: "image/webp" });
    assert.equal(detectImageType(SVG_PAYLOAD), null);
    assert.equal(detectImageType(Buffer.from("not an image")), null);
    assert.equal(resolveSafeAvatarPath("../secret.txt"), null);
    assert.equal(resolveSafeAvatarPath("reimbursements/file.pdf"), null);
  });

  test("rejects SVG, spoofed MIME types, and files over 2 MB", async () => {
    const svgRes = await uploadAvatar(tokenA, SVG_PAYLOAD, "evil.svg", "image/svg+xml");
    assert.equal(svgRes.status, 400);

    const spoofRes = await uploadAvatar(tokenA, SVG_PAYLOAD, "fake.png", "image/png");
    assert.equal(spoofRes.status, 400);

    const big = Buffer.concat([VALID_PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const bigRes = await uploadAvatar(tokenA, big, "huge.png", "image/png");
    assert.equal(bigRes.status, 413);
  });

  test("two users upload, replace (deleting old file), and view safely without admin perms", async () => {
    // User A uploads PNG
    const upA1 = await uploadAvatar(tokenA, VALID_PNG, "my-real-name.png", "image/png");
    assert.equal(upA1.status, 200);
    const urlA1 = upA1.body.data.avatar as string;
    const fileA1 = extractManagedAvatarFilename(urlA1)!;
    assert.ok(AVATAR_FILENAME_REGEX.test(fileA1), "Filename must be UUID.ext");
    assert.equal(fileA1.includes("my-real-name"), false);
    assert.ok(await fs.stat(path.join(tmpAvatarsDir, fileA1)));

    // User B uploads JPG (different photo, same display name "Alex Smith")
    const upB = await uploadAvatar(tokenB, VALID_JPG, "photo-b.jpg", "image/jpeg");
    assert.equal(upB.status, 200);
    const urlB = upB.body.data.avatar as string;
    assert.notEqual(urlA1, urlB);

    // Replace User A's picture with WebP -> old PNG file must be deleted
    const upA2 = await uploadAvatar(tokenA, VALID_WEBP, "replaced.webp", "image/webp");
    assert.equal(upA2.status, 200);
    const urlA2 = upA2.body.data.avatar as string;
    const fileA2 = extractManagedAvatarFilename(urlA2)!;
    assert.notEqual(fileA1, fileA2);
    await assert.rejects(() => fs.stat(path.join(tmpAvatarsDir, fileA1)), /ENOENT/);
    assert.ok(await fs.stat(path.join(tmpAvatarsDir, fileA2)));

    // Same-workspace teammate (User B) can view User A's avatar via Bearer token
    const viewByB = await fetch(`${baseUrl}${urlA2}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(viewByB.status, 200);
    assert.equal(viewByB.headers.get("content-type"), "image/webp");
    assert.equal(viewByB.headers.get("x-content-type-options"), "nosniff");

    // Cross-company user (User C) gets 403
    const viewByC = await fetch(`${baseUrl}${urlA2}`, {
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert.equal(viewByC.status, 403);

    // Unauthenticated gets 401
    const unauth = await fetch(`${baseUrl}${urlA2}`);
    assert.equal(unauth.status, 401);

    // Static /uploads/avatars must NOT be exposed
    const staticAvatar = await fetch(`${baseUrl}/uploads/avatars/${fileA2}`);
    assert.equal(staticAvatar.status, 404);

    // Removed /uploads/reimbursements endpoint must not be exposed (404)
    const reimbRes = await fetch(`${baseUrl}/uploads/reimbursements/${fixtureReimbFile}`);
    assert.equal(reimbRes.status, 404);

    // Valid refreshToken cookie authorizes avatar view
    const viaCookie = await fetch(`${baseUrl}${urlA2}`, {
      headers: { Cookie: `refreshToken=${refreshA}` },
    });
    assert.equal(viaCookie.status, 200);

    // Expired refreshToken cookie is rejected (401)
    const expiredCookie = jwt.sign({ userId: ids.userA }, config.jwt.refreshSecret, { expiresIn: -10 });
    const viaExpired = await fetch(`${baseUrl}${urlA2}`, {
      headers: { Cookie: `refreshToken=${expiredCookie}` },
    });
    assert.equal(viaExpired.status, 401);

    // refreshToken cookie CANNOT authorize other protected endpoints
    const misuseCookie = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Cookie: `refreshToken=${refreshA}` },
    });
    assert.equal(misuseCookie.status, 401);

    // Logged-out / revoked refreshToken cookie is rejected (401)
    await db.update(users).set({ refreshToken: null }).where(eq(users.id, ids.userA));
    const viaRevoked = await fetch(`${baseUrl}${urlA2}`, {
      headers: { Cookie: `refreshToken=${refreshA}` },
    });
    assert.equal(viaRevoked.status, 401);

    // Same-name assignees map distinctly by user ID across tasks, Kanban, and Calendar
    const tasksRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${tokenA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(tasksRes.status, 200);
    const tasksJson = await tasksRes.json();
    const taskRow = tasksJson.data.find((t: any) => t.id === ids.taskId);
    assert.ok(taskRow);
    assert.deepEqual(taskRow.assignees, ["Alex Smith", "Alex Smith"]);
    const detailA = taskRow.assigneeDetails.find((d: any) => d.id === ids.userA);
    const detailB = taskRow.assigneeDetails.find((d: any) => d.id === ids.userB);
    assert.equal(detailA.avatar, urlA2);
    assert.equal(detailB.avatar, urlB);

    const calRes = await fetch(`${baseUrl}/api/calendar/tasks`, {
      headers: { Authorization: `Bearer ${tokenA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(calRes.status, 200);
    const calJson = await calRes.json();
    const calRow = calJson.data.find((t: any) => t.id === ids.taskId);
    assert.ok(calRow);
    assert.equal(calRow.assigneeDetails.find((d: any) => d.id === ids.userA).avatar, urlA2);
    assert.equal(calRow.assigneeDetails.find((d: any) => d.id === ids.userB).avatar, urlB);

    const kanbanRes = await fetch(`${baseUrl}/api/kanban/board`, {
      headers: { Authorization: `Bearer ${tokenA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(kanbanRes.status, 200);
    const kanbanJson = await kanbanRes.json();
    const allKanbanTasks = Object.values(kanbanJson.data)
      .flatMap((cols: any) => Object.values(cols))
      .flat() as any[];
    const kbRow = allKanbanTasks.find((t) => t.id === ids.taskId);
    assert.ok(kbRow);
    assert.equal(kbRow.assigneeDetails.find((d: any) => d.id === ids.userA).avatar, urlA2);
    assert.equal(kbRow.assigneeDetails.find((d: any) => d.id === ids.userB).avatar, urlB);

    // User A removes own avatar -> file deleted, User B's avatar untouched
    const rmA = await fetch(`${baseUrl}/api/users/me/avatar`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(rmA.status, 200);
    assert.equal((await rmA.json()).data.avatar, null);
    await assert.rejects(() => fs.stat(path.join(tmpAvatarsDir, fileA2)), /ENOENT/);

    const fileB = extractManagedAvatarFilename(urlB)!;
    assert.ok(await fs.stat(path.join(tmpAvatarsDir, fileB)));
  });
});
