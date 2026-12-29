import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { requireInternalUser } from "../src/middlewares/auth.middleware";

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: undefined as any,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: any) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

test("Step 6 — requireInternalUser default-deny guard & baseline SQL checks (DB-free)", async (t) => {
  await t.test("rejects unauthenticated requests with 401", () => {
    const req: any = {};
    const res = createMockRes();
    let called = false;
    requireInternalUser(req, res, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(res.statusCode, 401);
  });

  await t.test("denies CLIENT, undefined, empty, and unexpected userType with 403 INTERNAL_ONLY", () => {
    for (const userType of ["CLIENT", undefined, null, "", "PARTNER", "internal"]) {
      const req: any = {
        user: {
          id: "u1",
          email: "x@example.test",
          workspaceId: "ws1",
          roleId: "r1",
          role: "Employee",
          permissions: ["my_tasks"],
          emailVerified: true,
          userType,
          companyId: userType === "CLIENT" ? "c1" : null,
        },
      };
      const res = createMockRes();
      let called = false;
      requireInternalUser(req, res, () => {
        called = true;
      });
      assert.equal(called, false, `userType=${String(userType)} must be denied`);
      assert.equal(res.statusCode, 403);
      assert.equal(res.body?.code, "INTERNAL_ONLY");
    }
  });

  await t.test("allows explicit INTERNAL user", () => {
    const req: any = {
      user: {
        id: "u2",
        email: "staff@example.test",
        workspaceId: "ws1",
        roleId: "r1",
        role: "Employee",
        permissions: [],
        emailVerified: true,
        userType: "INTERNAL",
        companyId: null,
      },
    };
    const res = createMockRes();
    let called = false;
    requireInternalUser(req, res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(res.statusCode, 200);
  });

  await t.test("every internal route module wires requireInternalUser", () => {
    const routeFiles = [
      "../src/modules/users/user.routes.ts",
      "../src/modules/roles/role.routes.ts",
      "../src/modules/activity/activity.routes.ts",
      "../src/modules/workspaces/workspace.routes.ts",
      "../src/modules/teams/team.routes.ts",
      "../src/modules/email/email.routes.ts",
      "../src/modules/email/email-outbox.routes.ts",
      "../src/modules/notifications/notification.routes.ts",
      "../src/modules/tasks/task.routes.ts",
      "../src/modules/events/user-event.routes.ts",
      "../src/modules/dashboard/dashboard.routes.ts",
      "../src/modules/kanban/kanban.routes.ts",
      "../src/modules/calendar/calendar.routes.ts",
      "../src/modules/analytics/analytics.routes.ts",
      "../src/modules/mcp/mcp.oauth.routes.ts",
    ];
    for (const rel of routeFiles) {
      const content = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      assert.match(
        content,
        /requireInternalUser/,
        `${rel} must enforce requireInternalUser`,
      );
    }

    const avatarSvc = fs.readFileSync(
      path.resolve(__dirname, "../src/modules/users/avatar.service.ts"),
      "utf8",
    );
    assert.match(avatarSvc, /user\.userType !== "INTERNAL"/);

    const attachmentSvc = fs.readFileSync(
      path.resolve(__dirname, "../src/modules/tasks/task-attachment.service.ts"),
      "utf8",
    );
    assert.match(attachmentSvc, /user\.userType !== "INTERNAL"/);
  });

  await t.test("baseline.sql uses utf8mb4, explicit timestamp defaults, ON DELETE RESTRICT on users.company_id, and INR default", () => {
    const sqlPath = path.resolve(__dirname, "../sql/baseline.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    const tableMatches = sql.match(/^CREATE TABLE IF NOT EXISTS `/gm) || [];
    assert.equal(tableMatches.length, 38, "baseline.sql must define all 38 tables (including crm_consent_logs, crm_import_logs)");

    assert.doesNotMatch(sql, /taskflow/i, "baseline.sql must not mention taskflow");
    assert.match(
      sql,
      /CONSTRAINT `fk_users_company` FOREIGN KEY \(`company_id`\) REFERENCES `companies` \(`id`\) ON DELETE RESTRICT/,
    );
    assert.match(sql, /`currency` char\(3\) NOT NULL DEFAULT 'INR'/);

    const engineLines = sql.match(/ENGINE=InnoDB[^;]*;/g) || [];
    assert.equal(engineLines.length, 38);
    for (const line of engineLines) {
      assert.match(line, /CHARSET=utf8mb4/);
      assert.match(line, /COLLATE=utf8mb4_unicode_ci/);
    }

    const tsLines = sql
      .split(/\r?\n/)
      .filter((l) => /^\s+`[^`]+`\s+timestamp\b/i.test(l));
    assert.ok(tsLines.length > 0);
    for (const line of tsLines) {
      assert.match(
        line,
        /(DEFAULT CURRENT_TIMESTAMP|NULL DEFAULT NULL)/i,
        `TIMESTAMP column lacks explicit default: ${line.trim()}`,
      );
    }

    // Expiry / lock columns must NOT have ON UPDATE CURRENT_TIMESTAMP
    for (const col of [
      "access_expires_at",
      "refresh_expires_at",
      "expires_at",
      "locked_until",
      "next_attempt_at",
      "occurred_at",
    ]) {
      const colLines = tsLines.filter((l) => l.includes(`\`${col}\``));
      for (const line of colLines) {
        assert.doesNotMatch(
          line,
          /ON UPDATE/i,
          `${col} must NOT auto-update: ${line.trim()}`,
        );
      }
    }
  });
});
