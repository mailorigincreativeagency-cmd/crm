import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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

import { WorkspaceController } from "../src/modules/workspaces/workspace.controller";
import { WorkspaceService } from "../src/modules/workspaces/workspace.service";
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

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

describe("Workspace creation disabled (DB-free)", () => {
  test("WorkspaceController.createWorkspace returns 403 for both Employee and Admin", async () => {
    const controller = new WorkspaceController();

    for (const role of ["Employee", "Manager", "Admin"]) {
      const res = makeMockRes();
      await controller.createWorkspace(
        { body: { name: "Evil Workspace" }, user: { id: "u1", role } } as any,
        res,
        () => {
          throw new Error("next should not be called");
        },
      );
      assert.equal(res.getStatus(), 403);
      assert.equal(res.getBody().error.code, "WORKSPACE_CREATION_DISABLED");
    }
  });

  test("WorkspaceService.createWorkspace throws 403 WORKSPACE_CREATION_DISABLED", async () => {
    const service = new WorkspaceService();
    await assert.rejects(
      () => service.createWorkspace({ name: "Evil Workspace" }, "u1"),
      (err: any) =>
        err.statusCode === 403 && err.code === "WORKSPACE_CREATION_DISABLED",
    );
  });

  test("AuthService.register also remains disabled (no workspace creation via signup)", async () => {
    const authService = new AuthService();
    await assert.rejects(
      () => authService.register({} as any),
      (err: any) => err.statusCode === 403 && err.code === "REGISTRATION_DISABLED",
    );
  });

  test("No code path in server/src inserts into workspaces table", () => {
    const srcDir = path.resolve(__dirname, "..", "src");
    const offenders: string[] = [];
    for (const file of collectTsFiles(srcDir)) {
      const content = fs.readFileSync(file, "utf8");
      if (/\.insert\(\s*workspaces\s*\)/.test(content)) {
        offenders.push(path.relative(srcDir, file));
      }
    }
    assert.deepEqual(offenders, []);
  });
});
