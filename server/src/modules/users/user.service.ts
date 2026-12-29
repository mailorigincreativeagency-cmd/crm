// src/modules/users/user.service.ts
import { db } from "../../db/drizzle";
import {
  users,
  roles,
  permissions,
  rolePermissions,
  userPermissions,
  activityLogs,
  attendance,
  leaves,
  tasks,
  emailTemplates,
  workspaces,
  workspaceMembers,
  teams,
} from "../../db/schema";
import { eq, and, like, or, sql, ne } from "drizzle-orm";
import argon2 from "argon2";
import { v4 as uuidv4 } from "uuid";
import { EmailService } from "../auth/email.service";
import { ActivityService } from "../activity/activity.service";
import { AppError } from "../../utils/AppError";
import { mcpOAuthService } from "../mcp/mcp.oauth.service";
import {
  assertCanAssignRole,
  assertCanManageTargetUser,
  assertNotLastActiveAdmin,
  isAdminRoleName,
  verifyPasswordSafe,
} from "../roles/access-guards";

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  roleId: string;
  team?: string;
  phone?: string;
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  roleId?: string;
  team?: string;
  phone?: string;
  isActive?: "Active" | "Deactivated";
  employmentType?: "Full-time" | "Contract" | "Remote";
}

export interface UserPermissionInput {
  permissionId: string;
  granted: boolean;
}

const emailService = new EmailService();
const activityService = new ActivityService();

export class UserService {
  /**
   * Helper: Generate avatar initials from name
   */
  private getInitials(name: string): string {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  }

  /**
   * Helper: Get user permissions (role defaults + overrides)
   */
  private async getUserPermissions(
    userId: string,
    roleId: string,
  ): Promise<string[]> {
    const rolePerms = await db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, roleId));

    const permissionSet = new Set<string>(
      rolePerms.map((p: { name: string }) => p.name),
    );

    const overrides = await db
      .select({
        name: permissions.name,
        granted: userPermissions.granted,
      })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(eq(userPermissions.userId, userId));

    overrides.forEach((override: { name: string; granted: boolean | null }) => {
      if (override.granted === true) {
        permissionSet.add(override.name);
      } else {
        permissionSet.delete(override.name);
      }
    });

    return Array.from(permissionSet);
  }

  /**
   * Get all users in a workspace
   */
  async getWorkspaceUsers(workspaceId: string, search?: string) {
    const userList = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        roleId: workspaceMembers.roleId,
        role: roles.name,
        team: teams.name,
        teamId: workspaceMembers.teamId,
        isActive: users.isActive,
        employmentType: users.employmentType,
        emailVerified: users.emailVerified,
        avatar: users.avatar,
        workspaceId: workspaceMembers.workspaceId,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        search
          ? and(
              eq(workspaceMembers.workspaceId, workspaceId),
              or(
                like(users.name, `%${search}%`),
                like(users.email, `%${search}%`),
              ),
            )
          : eq(workspaceMembers.workspaceId, workspaceId),
      );

    const usersWithPermissions = await Promise.all(
      userList.map(async (user) => {
        const perms = await this.getUserPermissions(user.id, user.roleId);

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          roleId: user.roleId,
          team: user.team,
          teamId: user.teamId,
          isActive: user.isActive,
          employmentType: user.employmentType,
          emailVerified: user.emailVerified,
          avatar: user.avatar,
          avatarInitials: this.getInitials(user.name),
          workspaceId: user.workspaceId,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          lastLoginAt: user.lastLoginAt,
          permissions: perms,
          permissionsCount: perms.length,
        };
      }),
    );

    return usersWithPermissions;
  }

  /**
   * Get single user by ID
   */
  async getUserById(userId: string, workspaceId?: string) {
    const whereClause = workspaceId
      ? and(eq(users.id, userId), eq(workspaceMembers.workspaceId, workspaceId))
      : eq(users.id, userId);

    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        roleId: workspaceMembers.roleId,
        role: roles.name,
        team: teams.name,
        teamId: workspaceMembers.teamId,
        isActive: users.isActive,
        employmentType: users.employmentType,
        emailVerified: users.emailVerified,
        avatar: users.avatar,
        workspaceId: workspaceMembers.workspaceId,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(whereClause)
      .limit(1);

    if (!user) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    const perms = await this.getUserPermissions(user.id, user.roleId);

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      roleId: user.roleId,
      team: user.team,
      teamId: user.teamId,
      isActive: user.isActive,
      employmentType: user.employmentType,
      emailVerified: user.emailVerified,
      avatar: user.avatar,
      avatarInitials: this.getInitials(user.name),
      workspaceId: user.workspaceId,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastLoginAt: user.lastLoginAt,
      permissions: perms,
      permissionsCount: perms.length,
    };
  }

  private async countActiveAdminsInWorkspace(workspaceId: string): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
          sql`LOWER(TRIM(${roles.name})) = 'admin'`,
        ),
      );

    return Number(row?.count ?? 0);
  }

  private async revokeUserSessions(
    userId: string,
    workspaceId: string | null,
    reason: string,
  ): Promise<void> {
    await db
      .update(users)
      .set({ refreshToken: null })
      .where(eq(users.id, userId));
    await mcpOAuthService.revokeUserTokens(userId, workspaceId, reason);
  }

  /**
   * Create a new user
   */
  async createUser(
    input: CreateUserInput,
    workspaceId: string,
    createdById?: string,
    ipAddress?: string,
    actorRole?: string,
  ) {
    const { name, email, password, roleId, team, phone } = input;

    // Validate role exists
    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);

    if (!role) {
      throw new AppError("Invalid role", 400, "INVALID_ROLE");
    }

    assertCanAssignRole({ actorRole, targetRoleName: role.name });

    // Check if user already exists
    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    let userId: string;
    let isNewUser = false;

    // Look up team ID if team name is provided
    let teamId: string | null = null;
    if (team) {
      const [teamRecord] = await db
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.name, team), eq(teams.workspaceId, workspaceId)))
        .limit(1);
      teamId = teamRecord?.id || null;
    }

    if (existingUser) {
      // User exists - check if already in this workspace
      const [existingMember] = await db
        .select()
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, existingUser.id),
            eq(workspaceMembers.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (existingMember) {
        throw new Error("User is already a member of this workspace");
      }

      userId = existingUser.id;
    } else {
      // Create new user
      isNewUser = true;

      if (!password) {
        throw new Error("Password is required for new users");
      }

      const hashedPassword = await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });

      userId = uuidv4();

      // FIXED: No roleId, workspaceId, team, teamId in users table
      await db.insert(users).values({
        id: userId,
        email,
        name,
        phone: phone || null,
        password: hashedPassword,
        isActive: "Deactivated",
        emailVerified: true,
      });
    }

    // Add user to workspace_members
    await db.insert(workspaceMembers).values({
      id: uuidv4(),
      userId: userId,
      workspaceId: workspaceId,
      roleId: roleId,
      teamId: teamId,
    });

    // Log activity
    await activityService.logActivity({
      userId: createdById || userId,
      workspaceId: workspaceId,
      action: "Create",
      actionTitle: isNewUser
        ? `invited ${name || email} to workspace`
        : `added ${name || existingUser?.name} to workspace`,
      entityType: "user",
      entityId: userId,
      details: {
        userName: name || existingUser?.name,
        userEmail: email,
        isNewUser,
        team: team || null,
      },
      ipAddress: ipAddress,
    });

    // Queue onboarding email in the background only for new users
    if (isNewUser) {
      const [workspace] = await db
        .select({ name: workspaces.name })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);

      const workspaceName = workspace?.name || "Your Workspace";
      const tempPassword = password!;
      void emailService
        .sendOnboardingEmail(email, name, tempPassword, workspaceName, {
          workspaceId,
          senderId: createdById || null,
          userId,
        })
        .catch((error) => {
          console.error(
            `Failed to send onboarding email to ${email}:`,
            error?.message || error,
          );
        });
    }

    return this.getUserById(userId, workspaceId);
  }

  /**
   * Update user details
   */
  async updateUser(
    userId: string,
    input: UpdateUserInput & Record<string, unknown>,
    updatedById: string,
    workspaceId: string,
    actorPermissions: string[],
    ipAddress?: string,
    actorRole?: string,
  ) {
    const rawInput = input || {};

    if ("password" in rawInput && rawInput.password !== undefined) {
      throw new AppError(
        "Use the password change endpoint to update password",
        400,
        "PASSWORD_NOT_ALLOWED",
      );
    }

    const { name, email, roleId, team, phone, isActive, employmentType } =
      rawInput as UpdateUserInput;

    const isAdmin = actorPermissions.includes("user_management");
    const isSelf = userId === updatedById;

    const hasPrivilegedFields =
      roleId !== undefined ||
      isActive !== undefined ||
      team !== undefined ||
      employmentType !== undefined ||
      email !== undefined;

    if (!isAdmin) {
      if (!isSelf) {
        throw new AppError(
          "You can only update your own profile",
          403,
          "FORBIDDEN",
        );
      }
      if (hasPrivilegedFields) {
        throw new AppError(
          "You don't have permission to modify these fields",
          403,
          "FORBIDDEN",
        );
      }
    }

    // Target user must already be a member of the verified workspace.
    // Never create a workspace membership during an update.
    const [existingMember] = await db
      .select({
        id: workspaceMembers.id,
        userId: workspaceMembers.userId,
        workspaceId: workspaceMembers.workspaceId,
        roleId: workspaceMembers.roleId,
        teamId: workspaceMembers.teamId,
        roleName: roles.name,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!existingMember) {
      throw new AppError(
        "User not found in this workspace",
        404,
        "USER_NOT_FOUND",
      );
    }

    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!existingUser) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    const roleChanged =
      roleId !== undefined && roleId !== existingMember.roleId;

    // Enforce Admin-only management of Admin accounts and block self role change
    assertCanManageTargetUser({
      actorRole,
      actorId: updatedById,
      targetUserId: userId,
      targetCurrentRoleName: existingMember.roleName,
      changingRole: roleChanged,
    });

    // Admins must not change email or global status for users who belong to another company.
    if (isAdmin && (email !== undefined || isActive !== undefined)) {
      const [otherMembership] = await db
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, userId),
            ne(workspaceMembers.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (otherMembership) {
        if (email !== undefined && email !== existingUser.email) {
          throw new AppError(
            "Cannot change email for a user who belongs to another workspace",
            403,
            "MULTI_WORKSPACE_USER_RESTRICTED",
          );
        }
        if (isActive !== undefined && isActive !== existingUser.isActive) {
          throw new AppError(
            "Cannot change global status for a user who belongs to another workspace",
            403,
            "MULTI_WORKSPACE_USER_RESTRICTED",
          );
        }
      }
    }

    // Check email uniqueness if changed
    if (email !== undefined && email !== existingUser.email) {
      const [emailTaken] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (emailTaken) {
        throw new AppError("Email already in use", 409, "EMAIL_ALREADY_EXISTS");
      }
    }

    // Validate role if changed
    let nextRoleName: string | undefined = undefined;
    if (roleId !== undefined) {
      const [role] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, roleId))
        .limit(1);

      if (!role) {
        throw new AppError("Invalid role", 400, "INVALID_ROLE");
      }

      nextRoleName = role.name;

      if (roleChanged) {
        assertCanAssignRole({ actorRole, targetRoleName: role.name });
      }
    }

    // Keep at least one active Admin in this workspace
    const targetIsActiveAdmin =
      isAdminRoleName(existingMember.roleName) &&
      existingUser.isActive === "Active";
    const willDemote =
      roleChanged && nextRoleName !== undefined && !isAdminRoleName(nextRoleName);
    const willDeactivate =
      isActive === "Deactivated" && existingUser.isActive === "Active";

    if (targetIsActiveAdmin && (willDemote || willDeactivate)) {
      const activeAdminCount = await this.countActiveAdminsInWorkspace(workspaceId);
      assertNotLastActiveAdmin({
        targetIsActiveAdmin,
        willLoseActiveAdmin: willDemote || willDeactivate,
        activeAdminCount,
      });
    }

    // Validate team belongs to this workspace before applying any updates
    let resolvedTeamId: string | null | undefined = undefined;
    if (team !== undefined) {
      if (team && team.trim() !== "") {
        const [teamRecord] = await db
          .select({ id: teams.id })
          .from(teams)
          .where(and(eq(teams.name, team), eq(teams.workspaceId, workspaceId)))
          .limit(1);

        if (!teamRecord) {
          throw new AppError(
            "Team does not belong to this workspace",
            400,
            "INVALID_TEAM",
          );
        }
        resolvedTeamId = teamRecord.id;
      } else {
        resolvedTeamId = null;
      }
    }

    // Update global user fields
    const updateData: any = {};

    if (name !== undefined) {
      updateData.name = name;
    }

    if (phone !== undefined) {
      updateData.phone = phone;
    }

    if (isAdmin) {
      if (email !== undefined && email !== existingUser.email) {
        updateData.email = email;
      }

      if (isActive !== undefined && isActive !== existingUser.isActive) {
        if (userId === updatedById && isActive === "Deactivated") {
          throw new AppError(
            "You cannot deactivate your own account.",
            400,
            "CANNOT_DEACTIVATE_SELF",
          );
        }

        updateData.isActive = isActive;

        if (isActive === "Deactivated") {
          updateData.refreshToken = null;
        }
      }

      if (employmentType !== undefined) {
        updateData.employmentType = employmentType;
      }
    }

    if (Object.keys(updateData).length > 0) {
      await db.update(users).set(updateData).where(eq(users.id, userId));
    }

    // Immediate MCP access revocation on account deactivation
    if (updateData.isActive === "Deactivated") {
      await mcpOAuthService.revokeUserTokens(userId, null, "user_deactivated");
    }

    // Update role / team in existing workspace_members row only
    if (isAdmin) {
      if (roleChanged && roleId !== undefined) {
        await db
          .update(workspaceMembers)
          .set({ roleId: roleId })
          .where(
            and(
              eq(workspaceMembers.userId, userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          );

        // End refresh tokens and MCP tokens on role change
        await this.revokeUserSessions(userId, workspaceId, "role_changed");
      }

      if (resolvedTeamId !== undefined) {
        await db
          .update(workspaceMembers)
          .set({ teamId: resolvedTeamId })
          .where(
            and(
              eq(workspaceMembers.userId, userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          );
      }
    }

    let actionTitle = `updated user ${name || existingUser.name}`;

    if (roleChanged && nextRoleName) {
      actionTitle = `changed role for ${name || existingUser.name} from ${existingMember.roleName} to ${nextRoleName}`;
    }

    if (isActive === "Active" && existingUser.isActive !== "Active") {
      actionTitle = `activated user ${existingUser.name}`;
    }

    if (isActive === "Deactivated" && existingUser.isActive !== "Deactivated") {
      actionTitle = `deactivated user ${existingUser.name}`;
    }

    // Log activity
    await activityService.logActivity({
      userId: updatedById,
      workspaceId: workspaceId,
      action: "Update",
      actionTitle: actionTitle,
      entityType: "user",
      entityId: userId,
      details: {
        userName: name || existingUser.name,
        userEmail: email || existingUser.email,
        roleChanged,
        ...(roleChanged
          ? {
              previousRoleId: existingMember.roleId,
              previousRoleName: existingMember.roleName,
              newRoleId: roleId,
              newRoleName: nextRoleName,
            }
          : {}),
        isActiveChanged:
          isActive !== undefined && isActive !== existingUser.isActive,
        changes: rawInput,
      },
      ipAddress: ipAddress,
    });

    return this.getUserById(userId, workspaceId);
  }

  /**
   * Delete user and all related records
   */
  async deleteUser(
    userId: string,
    deletedById: string,
    workspaceId: string,
    ipAddress?: string,
    actorRole?: string,
  ) {
    const [membership] = await db
      .select({
        id: workspaceMembers.id,
        roleId: workspaceMembers.roleId,
        roleName: roles.name,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new AppError("User not found in this workspace", 404, "USER_NOT_FOUND");
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    assertCanManageTargetUser({
      actorRole,
      actorId: deletedById,
      targetUserId: userId,
      targetCurrentRoleName: membership.roleName,
    });

    const targetIsActiveAdmin =
      isAdminRoleName(membership.roleName) && user.isActive === "Active";
    if (targetIsActiveAdmin) {
      const activeAdminCount = await this.countActiveAdminsInWorkspace(workspaceId);
      assertNotLastActiveAdmin({
        targetIsActiveAdmin,
        willLoseActiveAdmin: true,
        activeAdminCount,
      });
    }

    // Remove membership from this workspace only
    await db
      .delete(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      );

    // End refresh tokens and MCP tokens immediately
    await this.revokeUserSessions(
      userId,
      workspaceId,
      "workspace_member_removed",
    );

    // Delete workspace-scoped records only (do not wipe other companies' data)
    await db
      .delete(activityLogs)
      .where(
        and(
          eq(activityLogs.userId, userId),
          eq(activityLogs.workspaceId, workspaceId),
        ),
      );
    await db
      .delete(attendance)
      .where(
        and(
          eq(attendance.userId, userId),
          eq(attendance.workspaceId, workspaceId),
        ),
      );
    await db
      .delete(leaves)
      .where(
        and(
          eq(leaves.userId, userId),
          eq(leaves.workspaceId, workspaceId),
        ),
      );

    // Nullify nullable task references inside this workspace only (createdById is NOT NULL)
    await db
      .update(tasks)
      .set({ assigneeId: null })
      .where(
        and(eq(tasks.assigneeId, userId), eq(tasks.workspaceId, workspaceId)),
      );
    await db
      .update(tasks)
      .set({ updatedById: null })
      .where(
        and(eq(tasks.updatedById, userId), eq(tasks.workspaceId, workspaceId)),
      );

    // Check if user has other workspace memberships
    const [otherMembership] = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId))
      .limit(1);

    // Only delete global overrides and user record if no other workspace memberships
    if (!otherMembership) {
      await db
        .delete(userPermissions)
        .where(eq(userPermissions.userId, userId));

      await db
        .update(emailTemplates)
        .set({ createdById: null })
        .where(eq(emailTemplates.createdById, userId));

      const [createdTask] = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(eq(tasks.createdById, userId))
        .limit(1);

      if (!createdTask) {
        await db.delete(users).where(eq(users.id, userId));
      } else {
        await db
          .update(users)
          .set({ isActive: "Deactivated", refreshToken: null })
          .where(eq(users.id, userId));
      }
    }

    await activityService.logActivity({
      userId: deletedById,
      workspaceId: workspaceId,
      action: "Delete",
      actionTitle: `removed user ${user.name}`,
      entityType: "user",
      entityId: userId,
      details: { userName: user.name, userEmail: user.email },
      ipAddress: ipAddress,
    });

    return { success: true, message: "User deleted successfully" };
  }

  /**
   * Update all user permissions (replace all overrides)
   */
  async updateUserPermissions(
    userId: string,
    permissionsInput: UserPermissionInput[],
    workspaceId?: string,
    actorId?: string,
    actorRole?: string,
    ipAddress?: string,
  ) {
    const [membership] = workspaceId
      ? await db
          .select({ id: workspaceMembers.id, roleName: roles.name })
          .from(workspaceMembers)
          .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
          .where(
            and(
              eq(workspaceMembers.userId, userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          )
          .limit(1)
      : [{ id: "", roleName: "" }];

    if (workspaceId && !membership) {
      throw new AppError("User not found in this workspace", 404, "USER_NOT_FOUND");
    }

    assertCanManageTargetUser({
      actorRole,
      actorId: actorId ?? "",
      targetUserId: userId,
      targetCurrentRoleName: membership?.roleName ?? "",
      changingPermissions: true,
    });

    const previousOverrides = await db
      .select({
        permissionId: userPermissions.permissionId,
        granted: userPermissions.granted,
      })
      .from(userPermissions)
      .where(eq(userPermissions.userId, userId));

    await db.delete(userPermissions).where(eq(userPermissions.userId, userId));

    if (permissionsInput.length > 0) {
      await db.insert(userPermissions).values(
        permissionsInput.map((p) => ({
          userId,
          permissionId: p.permissionId,
          granted: p.granted,
        })),
      );
    }

    await this.revokeUserSessions(userId, workspaceId ?? null, "permissions_changed");

    if (actorId && workspaceId) {
      await activityService.logActivity({
        userId: actorId,
        workspaceId,
        action: "Update",
        actionTitle: "updated user permission overrides",
        entityType: "user_permissions",
        entityId: userId,
        details: {
          previousOverrides,
          newOverrides: permissionsInput,
        },
        ipAddress,
      });
    }

    return this.getUserById(userId, workspaceId);
  }

  /**
   * Add a single permission override
   */
  async addUserPermission(
    userId: string,
    permissionId: string,
    granted: boolean = true,
    workspaceId?: string,
    actorId?: string,
    actorRole?: string,
    ipAddress?: string,
  ) {
    const [membership] = workspaceId
      ? await db
          .select({ id: workspaceMembers.id, roleName: roles.name })
          .from(workspaceMembers)
          .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
          .where(
            and(
              eq(workspaceMembers.userId, userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          )
          .limit(1)
      : [{ id: "", roleName: "" }];

    if (workspaceId && !membership) {
      throw new AppError("User not found in this workspace", 404, "USER_NOT_FOUND");
    }

    assertCanManageTargetUser({
      actorRole,
      actorId: actorId ?? "",
      targetUserId: userId,
      targetCurrentRoleName: membership?.roleName ?? "",
      changingPermissions: true,
    });

    const [existing] = await db
      .select()
      .from(userPermissions)
      .where(
        and(
          eq(userPermissions.userId, userId),
          eq(userPermissions.permissionId, permissionId),
        ),
      )
      .limit(1);

    if (existing) {
      await db
        .update(userPermissions)
        .set({ granted })
        .where(
          and(
            eq(userPermissions.userId, userId),
            eq(userPermissions.permissionId, permissionId),
          ),
        );
    } else {
      await db.insert(userPermissions).values({
        userId,
        permissionId,
        granted,
      });
    }

    await this.revokeUserSessions(userId, workspaceId ?? null, "permissions_changed");

    if (actorId && workspaceId) {
      await activityService.logActivity({
        userId: actorId,
        workspaceId,
        action: "Update",
        actionTitle: granted
          ? "granted user permission override"
          : "revoked user permission override",
        entityType: "user_permissions",
        entityId: userId,
        details: {
          permissionId,
          previousGranted: existing ? existing.granted : null,
          newGranted: granted,
        },
        ipAddress,
      });
    }

    return this.getUserById(userId, workspaceId);
  }

  /**
   * Remove a permission override
   */
  async removeUserPermission(
    userId: string,
    permissionId: string,
    workspaceId?: string,
    actorId?: string,
    actorRole?: string,
    ipAddress?: string,
  ) {
    const [membership] = workspaceId
      ? await db
          .select({ id: workspaceMembers.id, roleName: roles.name })
          .from(workspaceMembers)
          .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
          .where(
            and(
              eq(workspaceMembers.userId, userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          )
          .limit(1)
      : [{ id: "", roleName: "" }];

    if (workspaceId && !membership) {
      throw new AppError("User not found in this workspace", 404, "USER_NOT_FOUND");
    }

    assertCanManageTargetUser({
      actorRole,
      actorId: actorId ?? "",
      targetUserId: userId,
      targetCurrentRoleName: membership?.roleName ?? "",
      changingPermissions: true,
    });

    await db
      .delete(userPermissions)
      .where(
        and(
          eq(userPermissions.userId, userId),
          eq(userPermissions.permissionId, permissionId),
        ),
      );

    await this.revokeUserSessions(userId, workspaceId ?? null, "permissions_changed");

    if (actorId && workspaceId) {
      await activityService.logActivity({
        userId: actorId,
        workspaceId,
        action: "Delete",
        actionTitle: "removed user permission override",
        entityType: "user_permissions",
        entityId: userId,
        details: {
          permissionId,
        },
        ipAddress,
      });
    }

    return this.getUserById(userId, workspaceId);
  }

  /**
   * Get all available roles
   */
  async getAllRoles() {
    return db.select().from(roles);
  }

  /**
   * Get all available permissions
   */
  async getAllPermissions() {
    return db.select().from(permissions);
  }

  /**
   * Change password
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) throw new AppError("User not found", 404, "USER_NOT_FOUND");

    const isValid = await verifyPasswordSafe(user.password, currentPassword);
    if (!isValid) {
      throw new AppError(
        "Current password is incorrect",
        400,
        "INVALID_CURRENT_PASSWORD",
      );
    }

    const hashedPassword = await argon2.hash(newPassword, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    await db
      .update(users)
      .set({ password: hashedPassword })
      .where(eq(users.id, userId));

    // Immediate MCP access revocation on password change
    await mcpOAuthService.revokeUserTokens(userId, null, "password_changed");

    return { success: true };
  }
}
