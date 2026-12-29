// src/db/seed.ts
import { db } from "./drizzle";
import { roles, permissions, rolePermissions } from "./schema";
import { v4 as uuidv4 } from "uuid";
import "dotenv/config";
import { eq } from "drizzle-orm";

console.log("🚀 Seeder starting...");

const ALL_PERMISSIONS = [
  // Dashboard & Tasks
  "dashboard_access",
  "my_tasks",
  "kanban_board",
  "calendar",

  // HR Module
  "hr_dashboard",
  "attendance",
  "leave_management",
  "leave_type_management",
  "hr_calendar",

  // Communication
  "email_center",

  // Teams
  "team_management",

  // Analytics
  "analytics",

  // Reimbursements
  "reimbursement_management",
  "reimbursements.view",
  "reimbursements.create",
  "reimbursements.approve",
  "reimbursements.reject",
  "reimbursements.pay",
  "reimbursements.expense_types.view",
  "reimbursements.expense_types.create",
  "reimbursements.expense_types.edit",
  "reimbursements.expense_types.delete",

  // Admin (restricted)
  "user_management",
  "workspaces",
  "role_management",
  "activity_logs",
];

const ROLE_DEFINITIONS: Array<{
  name: string;
  description: string;
  permissions: string[];
}> = [
  {
    name: "Admin",
    description: "Administrator with full access",
    permissions: ALL_PERMISSIONS,
  },
  {
    name: "HR",
    description: "HR Manager with HR module access",
    permissions: [
      "dashboard_access",
      "my_tasks",
      "kanban_board",
      "calendar",
      "hr_dashboard",
      "attendance",
      "leave_management",
      "leave_type_management",
      "hr_calendar",
      "email_center",
      "team_management",
      "reimbursement_management",
      "reimbursements.view",
      "reimbursements.create",
      "reimbursements.expense_types.view",
      "reimbursements.approve",
      "reimbursements.reject",
      "reimbursements.expense_types.create",
      "reimbursements.expense_types.edit",
      "reimbursements.expense_types.delete",
    ],
  },
  {
    name: "Manager",
    description: "Team Manager with team-level access",
    permissions: [
      "dashboard_access",
      "my_tasks",
      "kanban_board",
      "calendar",
      "email_center",
      "leave_management",
      "attendance",
      "reimbursements.view",
      "reimbursements.create",
      "reimbursements.expense_types.view",
    ],
  },
  {
    name: "Employee",
    description: "Regular Employee with basic access",
    permissions: [
      "dashboard_access",
      "my_tasks",
      "kanban_board",
      "calendar",
      "reimbursements.view",
      "reimbursements.create",
      "reimbursements.expense_types.view",
    ],
  },
];

function getModuleForPermission(permission: string): string {
  if (
    permission === "reimbursement_management" ||
    permission.startsWith("reimbursements.")
  )
    return "reimbursements";
  if (
    permission.startsWith("hr_") ||
    ["attendance", "leave_management", "leave_type_management"].includes(
      permission,
    )
  )
    return "hr";
  if (
    [
      "user_management",
      "workspaces",
      "role_management",
      "activity_logs",
    ].includes(permission)
  )
    return "admin";
  if (["my_tasks", "kanban_board", "calendar"].includes(permission))
    return "tasks";
  if (permission === "team_management") return "teams";
  if (permission === "email_center") return "communication";
  if (permission === "analytics") return "analytics";
  return "general";
}

function formatPermissionDescription(permission: string): string {
  return permission.replace(/[._]/g, " ").toUpperCase();
}

async function seed() {
  console.log("Testing database connection...");

  let permissionsAdded = 0;
  let rolesAdded = 0;
  let mappingsAdded = 0;

  await db.transaction(async (tx) => {
    // 1. Ensure all permissions exist (never delete or overwrite existing rows)
    const existingPerms = await tx
      .select({ id: permissions.id, name: permissions.name })
      .from(permissions);
    const permIds = new Map<string, string>(
      existingPerms.map((p) => [p.name, p.id]),
    );

    console.log(
      `Database connected, existing permissions: ${existingPerms.length}`,
    );

    for (const permName of ALL_PERMISSIONS) {
      if (permIds.has(permName)) {
        continue;
      }

      const id = uuidv4();
      await tx.insert(permissions).values({
        id,
        name: permName,
        description: formatPermissionDescription(permName),
        module: getModuleForPermission(permName),
      });
      permIds.set(permName, id);
      permissionsAdded++;
      console.log(`  + permission: ${permName}`);
    }

    // 2. Ensure all system roles exist (never delete or modify existing roles)
    const existingRoles = await tx
      .select({ id: roles.id, name: roles.name })
      .from(roles);
    const roleIds = new Map<string, string>(
      existingRoles.map((r) => [r.name, r.id]),
    );

    for (const roleDef of ROLE_DEFINITIONS) {
      let roleId = roleIds.get(roleDef.name);
      if (!roleId) {
        roleId = uuidv4();
        await tx.insert(roles).values({
          id: roleId,
          name: roleDef.name,
          description: roleDef.description,
          isSystem: true,
        });
        roleIds.set(roleDef.name, roleId);
        rolesAdded++;
        console.log(`  + role: ${roleDef.name}`);
      }
    }

    // 3. Ensure missing role_permissions mappings exist (never delete existing or user overrides)
    const existingMappings = await tx
      .select({
        roleId: rolePermissions.roleId,
        permissionId: rolePermissions.permissionId,
      })
      .from(rolePermissions);
    const mappingSet = new Set<string>(
      existingMappings.map((m) => `${m.roleId}:${m.permissionId}`),
    );

    for (const roleDef of ROLE_DEFINITIONS) {
      const roleId = roleIds.get(roleDef.name)!;
      for (const permName of roleDef.permissions) {
        const permId = permIds.get(permName);
        if (!permId) {
          throw new Error(`Permission not found in map: ${permName}`);
        }
        const key = `${roleId}:${permId}`;
        if (mappingSet.has(key)) {
          continue;
        }
        await tx.insert(rolePermissions).values({
          roleId,
          permissionId: permId,
        });
        mappingSet.add(key);
        mappingsAdded++;
        console.log(`  + mapping: ${roleDef.name} -> ${permName}`);
      }
    }
  });

  // Final verification summary (read-only)
  const finalRoles = await db.select().from(roles);
  const finalPerms = await db.select().from(permissions);
  const finalMappings = await db.select().from(rolePermissions);

  console.log("\n📊 ================================");
  console.log("   SEED CHANGES & SUMMARY");
  console.log("================================");
  console.log(`Permissions added: ${permissionsAdded} (total: ${finalPerms.length})`);
  console.log(`Roles added:       ${rolesAdded} (total: ${finalRoles.length})`);
  console.log(`Mappings added:    ${mappingsAdded} (total: ${finalMappings.length})\n`);

  for (const role of finalRoles) {
    const rolePermList = await db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, role.id));

    console.log(`📋 ${role.name} (${rolePermList.length} permissions):`);
    console.log(`   ${rolePermList.map((p) => p.name).sort().join(", ")}`);
    console.log("");
  }

  console.log("🎉 SEED COMPLETED SUCCESSFULLY!");
  console.log("📋 Permission Matrix:");
  console.log(
    "┌──────────┬──────────────────────────────────────────────────────────┐",
  );
  console.log(
    "│ Role     │ Permissions                                              │",
  );
  console.log(
    "├──────────┼──────────────────────────────────────────────────────────┤",
  );
  console.log(
    "│ Admin    │ ALL permissions (incl. all 10 reimbursement permissions) │",
  );
  console.log(
    "│ HR       │ dashboard, tasks, kanban, calendar, HR, leave types,     │",
  );
  console.log(
    "│          │ email, teams, reimbursement mgmt/view/create/approve/    │",
  );
  console.log(
    "│          │ reject & expense types (no reimbursements.pay)           │",
  );
  console.log(
    "│ Manager  │ dashboard, tasks, kanban, calendar, email, leave mgmt,   │",
  );
  console.log(
    "│          │ attendance, reimbursements view/create/expense_types.view│",
  );
  console.log(
    "│ Employee │ dashboard, tasks, kanban, calendar,                      │",
  );
  console.log(
    "│          │ reimbursements view/create/expense_types.view            │",
  );
  console.log(
    "└──────────┴──────────────────────────────────────────────────────────┘",
  );
}

console.log("Calling seed function...");
seed()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌ SEED FAILED:", error);
    process.exit(1);
  });
