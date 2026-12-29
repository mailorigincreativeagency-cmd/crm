import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import argon2 from "argon2";

// Safe dummy env for config validation (no DB connection, no real SMTP)
process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "unit-test-jwt-secret-not-real";
process.env.JWT_REFRESH_SECRET ||= "unit-test-refresh-secret-not-real";
process.env.DATABASE_URL ||= "mysql://unused:unused@127.0.0.1:3306/unused_test";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "test@example.test";
process.env.SMTP_PASS ||= "test-pass-unused";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import {
  assertAdminActor,
  assertCanAssignRole,
  assertCanCreateRoleName,
  assertCanManageTargetUser,
  assertCanModifyRole,
  assertNotLastActiveAdmin,
  isAdminRoleName,
  verifyPasswordSafe,
} from "../src/modules/roles/access-guards";
import { requireAdmin } from "../src/middlewares/auth.middleware";
import { AuthController } from "../src/modules/auth/auth.controller";
import { AuthService } from "../src/modules/auth/auth.service";

function makeMockRes() {
  let statusCode = 200;
  let body: any = undefined;
  const res: any = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: any) {
      body = payload;
      return res;
    },
    getStatus: () => statusCode,
    getBody: () => body,
  };
  return res;
}

describe("Step 3 — Role, Permission & Auth Security (DB-free)", () => {
  test("Rule 1: only Admin can assign Admin role or manage Admin accounts", () => {
    assert.equal(isAdminRoleName("Admin"), true);
    assert.equal(isAdminRoleName(" admin "), true);
    assert.equal(isAdminRoleName("Manager"), false);

    assert.throws(
      () => assertAdminActor("Manager", "edit role permissions"),
      (err: any) => err.statusCode === 403 && err.code === "ADMIN_ONLY",
    );
    assert.doesNotThrow(() => assertAdminActor("Admin", "edit role permissions"));

    assert.throws(
      () => assertCanAssignRole({ actorRole: "Manager", targetRoleName: "Admin" }),
      (err: any) => err.statusCode === 403 && err.code === "ADMIN_ONLY",
    );
    assert.doesNotThrow(() =>
      assertCanAssignRole({ actorRole: "Admin", targetRoleName: "Admin" }),
    );
    assert.doesNotThrow(() =>
      assertCanAssignRole({ actorRole: "Manager", targetRoleName: "Employee" }),
    );

    assert.throws(
      () =>
        assertCanManageTargetUser({
          actorRole: "Manager",
          actorId: "u1",
          targetUserId: "u2",
          targetCurrentRoleName: "Admin",
        }),
      (err: any) => err.statusCode === 403 && err.code === "ADMIN_ONLY",
    );
    assert.throws(
      () =>
        assertCanManageTargetUser({
          actorRole: "Manager",
          actorId: "u1",
          targetUserId: "u2",
          targetCurrentRoleName: "Employee",
          changingPermissions: true,
        }),
      (err: any) => err.statusCode === 403 && err.code === "ADMIN_ONLY",
    );
  });

  test("Rule 1b: role creation and modification guards", () => {
    assert.throws(
      () => assertCanCreateRoleName({ actorRole: "Manager", roleName: "Sales" }),
      (err: any) => err.statusCode === 403 && err.code === "ADMIN_ONLY",
    );
    assert.throws(
      () => assertCanCreateRoleName({ actorRole: "Admin", roleName: " admin " }),
      (err: any) => err.statusCode === 403 && err.code === "RESERVED_ROLE_NAME",
    );
    assert.doesNotThrow(() =>
      assertCanCreateRoleName({ actorRole: "Admin", roleName: "Sales Lead" }),
    );

    assert.throws(
      () =>
        assertCanModifyRole({
          actorRole: "Admin",
          actorRoleId: "r-admin",
          targetRoleId: "r-sys",
          targetRoleName: "Manager",
          targetIsSystem: true,
        }),
      (err: any) => err.statusCode === 403 && err.code === "SYSTEM_ROLE_PROTECTED",
    );
    assert.throws(
      () =>
        assertCanModifyRole({
          actorRole: "Admin",
          actorRoleId: "r-admin",
          targetRoleId: "r-custom",
          targetRoleName: "Custom",
          targetIsSystem: false,
          nextRoleName: "ADMIN",
        }),
      (err: any) => err.statusCode === 403 && err.code === "RESERVED_ROLE_NAME",
    );
  });

  test("Rule 2: nobody can change their own role or permissions", () => {
    assert.throws(
      () =>
        assertCanManageTargetUser({
          actorRole: "Admin",
          actorId: "u1",
          targetUserId: "u1",
          targetCurrentRoleName: "Admin",
          changingRole: true,
        }),
      (err: any) => err.statusCode === 403 && err.code === "CANNOT_MODIFY_OWN_ROLE",
    );
    assert.throws(
      () =>
        assertCanManageTargetUser({
          actorRole: "Admin",
          actorId: "u1",
          targetUserId: "u1",
          targetCurrentRoleName: "Admin",
          changingPermissions: true,
        }),
      (err: any) =>
        err.statusCode === 403 && err.code === "CANNOT_MODIFY_OWN_PERMISSIONS",
    );
    assert.throws(
      () =>
        assertCanModifyRole({
          actorRole: "Admin",
          actorRoleId: "r-custom",
          targetRoleId: "r-custom",
          targetRoleName: "Custom",
          targetIsSystem: false,
        }),
      (err: any) => err.statusCode === 403 && err.code === "CANNOT_MODIFY_OWN_ROLE",
    );
  });

  test("Rule 3: keep at least one active Admin", () => {
    assert.throws(
      () =>
        assertNotLastActiveAdmin({
          targetIsActiveAdmin: true,
          willLoseActiveAdmin: true,
          activeAdminCount: 1,
        }),
      (err: any) => err.statusCode === 400 && err.code === "LAST_ADMIN_REQUIRED",
    );
    assert.doesNotThrow(() =>
      assertNotLastActiveAdmin({
        targetIsActiveAdmin: true,
        willLoseActiveAdmin: true,
        activeAdminCount: 2,
      }),
    );
    assert.doesNotThrow(() =>
      assertNotLastActiveAdmin({
        targetIsActiveAdmin: false,
        willLoseActiveAdmin: true,
        activeAdminCount: 1,
      }),
    );
  });

  test("Middleware: requireAdmin rejects unauthenticated and non-Admin users", () => {
    const res1 = makeMockRes();
    let next1 = false;
    requireAdmin({} as any, res1, () => {
      next1 = true;
    });
    assert.equal(next1, false);
    assert.equal(res1.getStatus(), 401);

    const res2 = makeMockRes();
    let next2 = false;
    requireAdmin({ user: { role: "Manager" } } as any, res2, () => {
      next2 = true;
    });
    assert.equal(next2, false);
    assert.equal(res2.getStatus(), 403);
    assert.equal(res2.getBody().code, "ADMIN_ONLY");

    const res3 = makeMockRes();
    let next3 = false;
    requireAdmin({ user: { role: "Admin" } } as any, res3, () => {
      next3 = true;
    });
    assert.equal(next3, true);
  });

  test("Rule 6: verifyPasswordSafe handles empty, placeholder, and invalid hashes without throwing", async () => {
    assert.equal(await verifyPasswordSafe("", "Password123!"), false);
    assert.equal(await verifyPasswordSafe("   ", "Password123!"), false);
    assert.equal(await verifyPasswordSafe(null, "Password123!"), false);
    assert.equal(await verifyPasswordSafe(undefined, "Password123!"), false);
    assert.equal(
      await verifyPasswordSafe("!INVITED_NO_PASSWORD!", "Password123!"),
      false,
    );
    assert.equal(await verifyPasswordSafe("$argon2id$broken", "Password123!"), false);

    const validHash = await argon2.hash("CorrectHorse1!", {
      type: argon2.argon2id,
      memoryCost: 4096,
      timeCost: 1,
      parallelism: 1,
    });
    assert.equal(await verifyPasswordSafe(validHash, "WrongPassword!"), false);
    assert.equal(await verifyPasswordSafe(validHash, "CorrectHorse1!"), true);
    assert.equal(await verifyPasswordSafe(validHash, ""), false);
  });

  test("Rule 7: public registration is disabled in controller and service", async () => {
    const controller = new AuthController();
    const res = makeMockRes();
    await controller.register({ body: {} } as any, res, () => {
      throw new Error("next should not be called");
    });
    assert.equal(res.getStatus(), 403);
    assert.equal(res.getBody().error.code, "REGISTRATION_DISABLED");

    const service = new AuthService();
    await assert.rejects(
      () => service.register({} as any),
      (err: any) => err.statusCode === 403 && err.code === "REGISTRATION_DISABLED",
    );
  });

  test("Rules 4, 5 & 7 wiring checks in routes and services", () => {
    const root = path.resolve(__dirname, "..", "..");
    const roleRoutes = fs.readFileSync(
      path.join(root, "server/src/modules/roles/role.routes.ts"),
      "utf8",
    );
    assert.match(roleRoutes, /router\.post\("\/",\s*requireAdmin,/);
    assert.match(roleRoutes, /router\.put\("\/:id",\s*requireAdmin,/);
    assert.match(roleRoutes, /router\.delete\("\/:id",\s*requireAdmin,/);

    const userRoutes = fs.readFileSync(
      path.join(root, "server/src/modules/users/user.routes.ts"),
      "utf8",
    );
    assert.match(userRoutes, /router\.put\("\/:id\/permissions",\s*requireAdmin,/);
    assert.match(userRoutes, /router\.post\("\/:id\/permissions",\s*requireAdmin,/);
    assert.match(
      userRoutes,
      /router\.delete\(\s*"\/:id\/permissions\/:permissionId",\s*requireAdmin,/,
    );

    const userService = fs.readFileSync(
      path.join(root, "server/src/modules/users/user.service.ts"),
      "utf8",
    );
    assert.match(userService, /refreshToken:\s*null/);
    assert.match(userService, /entityType:\s*"user_permissions"/);
    assert.match(userService, /verifyPasswordSafe/);

    const roleService = fs.readFileSync(
      path.join(root, "server/src/modules/roles/role.service.ts"),
      "utf8",
    );
    assert.match(roleService, /role_permissions_changed/);
    assert.match(roleService, /role_deleted/);
    assert.match(roleService, /refreshToken:\s*null/);

    const appTsx = fs.readFileSync(
      path.join(root, "client/src/App.tsx"),
      "utf8",
    );
    assert.match(appTsx, /path="\/signup"[\s\S]*?<Navigate to="\/signin" replace \/>/);
  });
});
