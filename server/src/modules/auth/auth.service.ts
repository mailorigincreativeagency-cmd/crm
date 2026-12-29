// src/modules/auth/auth.service.ts
import { db } from "../../db/drizzle";
import {
  users,
  workspaces,
  roles,
  permissions,
  rolePermissions,
  userPermissions,
  activityLogs,
  workspaceMembers,
  teams,
  attendanceSettings,
} from "../../db/schema";
import { and, eq } from "drizzle-orm";
import argon2 from "argon2";
import { v4 as uuidv4 } from "uuid";
import {
  generateTokens,
  verifyRefreshToken,
  generateVerificationToken,
} from "../../utils/jwt";
import {
  RegisterInput,
  LoginInput,
  AuthResponse,
  UserWithPermissions,
} from "./auth.types";
import { EmailService } from "./email.service";
import { AppError } from "../../utils/AppError";
import { mcpOAuthService } from "../mcp/mcp.oauth.service";
import { verifyPasswordSafe } from "../roles/access-guards";

const emailService = new EmailService();

export class AuthService {
  /**
   * Register a new user, create workspace, and send verification email
   */
  async register(
    _input: RegisterInput,
    _ipAddress?: string,
  ): Promise<{
    user: any;
    message: string;
  }> {
    throw new AppError(
      "Public registration is disabled. Please contact your administrator for an invitation.",
      403,
      "REGISTRATION_DISABLED",
    );
  }

  async _disabledRegisterUnused(
    input: RegisterInput,
    ipAddress?: string,
  ): Promise<{
    user: any;
    message: string;
  }> {
    const {
      workspaceName,
      name,
      email,
      phone,
      password,
      timezone = "UTC",
    } = input;

    // 1. Check if user exists
    const existingUser = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existingUser.length > 0) {
      throw new AppError(
        "User with this email already exists",
        409,
        "EMAIL_ALREADY_EXISTS",
      );
    }

    // 2. Check if workspace name is taken
    const existingWorkspace = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.name, workspaceName))
      .limit(1);

    if (existingWorkspace.length > 0) {
      throw new AppError(
        "Workspace name is already taken. Please choose another.",
        409,
        "WORKSPACE_NAME_TAKEN",
      );
    }

    // 3. Hash password
    const hashedPassword = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    // 4. Get Admin role
    const [adminRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Admin"))
      .limit(1);

    if (!adminRole) {
      console.error("Admin role not found. Database seeder may be missing.");

      throw new AppError(
        "Admin role is not configured. Please contact the system administrator.",
        500,
        "ADMIN_ROLE_NOT_CONFIGURED",
      );
    }

    // 5. Generate verification token
    const verificationToken = generateVerificationToken();
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    return await db.transaction(async (tx) => {
      // 6. Create workspace
      const workspaceId = uuidv4();
      await tx.insert(workspaces).values({
        id: workspaceId,
        name: workspaceName,
        description: `${workspaceName} workspace`,
        timezone: timezone,
      });

      // 6.1 Create default attendance settings
      await tx.insert(attendanceSettings).values({
        id: uuidv4(),
        workspaceId,
        minimumPresentMinutes: 480,
        minimumHalfDayMinutes: 240,
      });

      // 7. Create user
      const userId = uuidv4();
      await tx.insert(users).values({
        id: userId,
        email,
        name,
        phone,
        password: hashedPassword,
        isActive: "Deactivated",
        emailVerified: false, // User must verify first
        emailVerificationToken: verificationToken,
        emailVerificationExpires: verificationExpires,
        lastLoginAt: null, // Changed to null because they haven't logged in yet
        lastLoginIp: null,
      });

      // 8. Add user to workspace_members as Admin
      await tx.insert(workspaceMembers).values({
        id: uuidv4(),
        userId: userId,
        workspaceId: workspaceId,
        roleId: adminRole.id,
        teamId: null,
      });

      // 9. Set user as workspace owner
      await tx
        .update(workspaces)
        .set({ ownerId: userId })
        .where(eq(workspaces.id, workspaceId));

      // 10. Log activity
      await tx.insert(activityLogs).values({
        userId: userId,
        workspaceId: workspaceId,
        actionTitle: `registered and created workspace "${workspaceName}"`,
        action: "Create",
        entityType: "user",
        entityId: userId,
        details: { workspaceName, email },
        ipAddress: ipAddress || null,
      });

      // 11. Send verification email immediately (redacted metadata in email_outbox, no token stored)
      void emailService
        .sendVerificationEmail(email, name, verificationToken, {
          userId,
          workspaceId,
        })
        .catch((error) => {
          console.error(
            `Failed to send verification email to ${email}:`,
            error?.message || error,
          );
        });

      // 12. Get user info (to confirm creation)
      const userWithPerms = await this.getUserWithPermissions(
        userId,
        workspaceId,
        tx,
      );

      // 13. Generate avatar initials
      const avatarInitials = name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);

      // 14. Final Return (No Tokens)
      return {
        user: {
          id: userWithPerms.id,
          email: userWithPerms.email,
          name: userWithPerms.name,
          role: userWithPerms.role,
          workspaceId: userWithPerms.workspaceId,
          workspaceName: workspaceName,
          avatarInitials,
          emailVerified: false,
        },
        message:
          "Registration successful! Please check your email to verify your account before logging in.",
      };
    });
  }

  /**
   * Verify email with token
   */
  async verifyEmail(
    token: string,
    ipAddress?: string,
  ): Promise<{ success: boolean; message: string }> {
    console.log("🔍 Starting email verification...");

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.emailVerificationToken, token))
      .limit(1);

    if (!user) {
      console.error("❌ No user found with token:", token?.substring(0, 20));

      throw new AppError(
        "Invalid or expired verification token.",
        400,
        "INVALID_VERIFICATION_TOKEN",
      );
    }

    console.log("✅ User found:", user.email);

    if (
      user.emailVerificationExpires &&
      new Date() > user.emailVerificationExpires
    ) {
      console.error("❌ Token expired at:", user.emailVerificationExpires);
      throw new AppError(
        "Verification token has expired. Please request a new one.",
        400,
        "VERIFICATION_TOKEN_EXPIRED",
      );
    }

    if (user.emailVerified) {
      console.log("ℹ️ Email already verified");
      return {
        success: true,
        message: "Email already verified! You can now log in.",
      };
    }

    console.log("📝 Updating user verification status...");
    await db
      .update(users)
      .set({
        emailVerified: true,
        isActive: "Active",
        emailVerificationToken: null,
        emailVerificationExpires: null,
      })
      .where(eq(users.id, user.id));

    console.log("✅ User verified in database");

    // Get workspace for activity log
    const [member] = await db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, user.id))
      .limit(1);

    void emailService.sendWelcomeEmail(user.email, user.name).catch((error) => {
      console.error(
        `⚠️ Failed to queue welcome email to ${user.email}:`,
        error?.message || error,
      );
    });

    try {
      await db.insert(activityLogs).values({
        userId: user.id,
        workspaceId: member?.workspaceId || null,
        action: "Verify",
        actionTitle: `${user.name} verified their email`,
        entityType: "user",
        entityId: user.id,
        ipAddress: ipAddress || null,
      });
      console.log("✅ Activity logged");
    } catch (error) {
      console.error("⚠️ Failed to log activity:", error);
    }

    console.log("🎉 Email verification complete!");
    return {
      success: true,
      message: "Email verified successfully! You can now log in.",
    };
  }

  /**
   * Resend verification email
   */
  async resendVerificationEmail(
    email: string,
  ): Promise<{ success: boolean; message: string }> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      throw new AppError("User not found.", 404, "USER_NOT_FOUND");
    }
    if (user.emailVerified) {
      throw new AppError(
        "Email is already verified.",
        409,
        "EMAIL_ALREADY_VERIFIED",
      );
    }

    const verificationToken = generateVerificationToken();
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db
      .update(users)
      .set({
        emailVerificationToken: verificationToken,
        emailVerificationExpires: verificationExpires,
      })
      .where(eq(users.id, user.id));

    void emailService
      .sendVerificationEmail(user.email, user.name, verificationToken, {
        userId: user.id,
      })
      .catch((error) => {
        console.error(
          `Failed to resend verification email to ${user.email}:`,
          error?.message || error,
        );
      });

    return {
      success: true,
      message: "Verification email sent! Please check your inbox.",
    };
  }

  /**
   * Login user
   */
  async login(
    input: LoginInput,
    ipAddress?: string,
  ): Promise<AuthResponse & { refreshToken: string }> {
    const { email, password } = input;

    // Get user by email
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        password: users.password,
        avatar: users.avatar,
        isActive: users.isActive,
        emailVerified: users.emailVerified,
        phone: users.phone,
        lastLoginAt: users.lastLoginAt,
        lastLoginIp: users.lastLoginIp,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // User does not exist
    if (!user) {
      throw new AppError(
        "Invalid email or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    // Verify password safely (empty or invalid hash returns 401 instead of crashing)
    const isValidPassword = await verifyPasswordSafe(user.password, password);

    if (!isValidPassword) {
      throw new AppError(
        "Invalid email or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    // Check email verification status
    if (!user.emailVerified) {
      throw new AppError(
        "Please verify your email before logging in.",
        403,
        "EMAIL_NOT_VERIFIED",
      );
    }

    // UPDATED: Check account status using the current isActive value.
    // This assumes users.isActive is an enum/string such as "Active" / "Inactive".
    if (user.isActive !== "Active") {
      throw new AppError(
        "Your account has been deactivated. Please contact your administrator.",
        403,
        "ACCOUNT_DEACTIVATED",
      );
    }

    // Get user's workspaces
    const userWorkspaces = await db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        workspaceName: workspaces.name,
        roleId: workspaceMembers.roleId,
        roleName: roles.name,
        teamId: workspaceMembers.teamId,
        teamName: teams.name,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(eq(workspaceMembers.userId, user.id));

    // User has no workspace access
    if (userWorkspaces.length === 0) {
      throw new AppError(
        "You are not a member of any workspace. Please contact your administrator.",
        403,
        "NO_WORKSPACE_ACCESS",
      );
    }

    // UPDATED: For now, use the first workspace as the active workspace.
    // Later, you can allow the user to select a workspace during login.
    const activeWorkspace = userWorkspaces[0];

    // Get permissions for the active workspace
    const userWithPerms = await this.getUserWithPermissions(
      user.id,
      activeWorkspace.workspaceId,
    );

    // Generate access and refresh tokens
    const tokens = generateTokens({
      userId: user.id,
      email: user.email,
      workspaceId: activeWorkspace.workspaceId,
      roleId: activeWorkspace.roleId,
    });

    // Hash refresh token before storing it in the database
    const hashedRefreshToken = await argon2.hash(tokens.refreshToken);

    // UPDATED: Store the current login information separately.
    // We use these same values in the response below instead of
    // user.lastLoginAt / user.lastLoginIp because those contain
    // the values from BEFORE this login.
    const currentLoginAt = new Date();
    const currentLoginIp = ipAddress || null;

    await db
      .update(users)
      .set({
        refreshToken: hashedRefreshToken,
        lastLoginAt: currentLoginAt,
        lastLoginIp: currentLoginIp,
      })
      .where(eq(users.id, user.id));

    // Generate avatar initials
    const avatarInitials = user.name
      .split(" ")
      .filter(Boolean)
      .map((name) => name[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

    // Log successful login activity
    await db.insert(activityLogs).values({
      userId: user.id,
      workspaceId: activeWorkspace.workspaceId,
      action: "Login",
      actionTitle: `${user.name} logged in`,
      entityType: "user",
      entityId: user.id,
      ipAddress: currentLoginIp,
    });

    // Return authenticated user information
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: activeWorkspace.roleName,
        team: activeWorkspace.teamName || null,
        teamId: activeWorkspace.teamId || null,
        phone: user.phone,
        workspaceId: activeWorkspace.workspaceId,
        workspaceName: activeWorkspace.workspaceName,
        avatar: user.avatar,
        permissions: userWithPerms.permissions,
        avatarInitials,
        emailVerified: user.emailVerified,

        // UPDATED: Return the CURRENT login information.
        // Previously this returned user.lastLoginAt/user.lastLoginIp,
        // which were the previous login values loaded before the update.
        lastLoginAt: currentLoginAt.toISOString(),
        lastLoginIp: currentLoginIp,

        // All workspaces the user belongs to
        workspaces: userWorkspaces.map((workspace) => ({
          workspaceId: workspace.workspaceId,
          workspaceName: workspace.workspaceName,
          roleId: workspace.roleId,
          roleName: workspace.roleName,
        })),

        // Active workspace
        activeWorkspaceId: activeWorkspace.workspaceId,
        activeWorkspaceName: activeWorkspace.workspaceName,
      },

      // Access token
      tokens: {
        accessToken: tokens.accessToken,
      },

      // Refresh token
      refreshToken: tokens.refreshToken,
    };
  }

  /**
   * Forgot password
   */
  async forgotPassword(
    email: string,
  ): Promise<{ success: boolean; message: string }> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      return {
        success: true,
        message:
          "If an account exists with this email, a password reset link has been sent.",
      };
    }

    const resetToken = generateVerificationToken();
    const resetExpires = new Date(Date.now() + 60 * 60 * 1000);

    await db
      .update(users)
      .set({
        passwordResetToken: resetToken,
        passwordResetExpires: resetExpires,
      })
      .where(eq(users.id, user.id));

    void emailService
      .sendPasswordResetEmail(user.email, user.name, resetToken, {
        userId: user.id,
      })
      .catch((error) => {
        console.error(
          `Failed to send password reset email to ${user.email}:`,
          error?.message || error,
        );
      });

    return {
      success: true,
      message:
        "If an account exists with this email, a password reset link has been sent.",
    };
  }

  /**
   * Reset password
   */
  async resetPassword(
    token: string,
    password: string,
  ): Promise<{ success: boolean; message: string }> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.passwordResetToken, token))
      .limit(1);

    if (!user) {
      throw new AppError(
        "Invalid or expired reset token.",
        400,
        "INVALID_PASSWORD_RESET_TOKEN",
      );
    }
    if (user.passwordResetExpires && new Date() > user.passwordResetExpires) {
      throw new AppError(
        "Reset token has expired. Please request a new one.",
        400,
        "PASSWORD_RESET_TOKEN_EXPIRED",
      );
    }

    const hashedPassword = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    await db
      .update(users)
      .set({
        password: hashedPassword,
        passwordResetToken: null,
        passwordResetExpires: null,
        refreshToken: null,
      })
      .where(eq(users.id, user.id));

    // Immediate MCP access revocation on password reset
    await mcpOAuthService.revokeUserTokens(user.id, null, "password_reset");

    return {
      success: true,
      message:
        "Password reset successfully! You can now log in with your new password.",
    };
  }

  /**
   * Refresh access token
   */
  async refreshToken(refreshToken: string): Promise<{ accessToken: string }> {
    const decoded = verifyRefreshToken(refreshToken);

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, decoded.userId))
      .limit(1);

    if (!user || !user.refreshToken) {
      throw new AppError(
        "Invalid refresh token.",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    if (user.isActive !== "Active") {
      throw new AppError(
        "Your account has been deactivated. Please contact your administrator.",
        403,
        "ACCOUNT_DEACTIVATED",
      );
    }

    const isValid = await argon2.verify(user.refreshToken, refreshToken);
    if (!isValid) {
      throw new AppError(
        "Invalid refresh token.",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    // Get workspace from workspace_members
    const [member] = await db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        roleId: workspaceMembers.roleId,
      })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, user.id))
      .limit(1);

    const tokens = generateTokens({
      userId: user.id,
      email: user.email,
      workspaceId: member?.workspaceId || "",
      roleId: member?.roleId || "",
    });

    return { accessToken: tokens.accessToken };
  }

  /**
   * Logout user
   */
  async logout(userId: string): Promise<void> {
    await db
      .update(users)
      .set({ refreshToken: null })
      .where(eq(users.id, userId));
  }

  /**
   * Get user with all permissions for a workspace
   */
  async getUserWithPermissions(
    userId: string,
    workspaceId?: string,
    tx?: any,
  ): Promise<UserWithPermissions> {
    const dbInstance = tx || db;

    // FIXED: Get user from users table (no roleId, workspaceId, team there)
    const [user] = await dbInstance
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        emailVerified: users.emailVerified,
        avatar: users.avatar,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new AppError("User not found.", 404, "USER_NOT_FOUND");
    }

    // FIXED: Get role, workspace, team from workspace_members
    let memberWhere;
    if (workspaceId) {
      memberWhere = and(
        eq(workspaceMembers.userId, userId),
        eq(workspaceMembers.workspaceId, workspaceId),
      );
    } else {
      memberWhere = eq(workspaceMembers.userId, userId);
    }

    const [member] = await dbInstance
      .select({
        roleId: workspaceMembers.roleId,
        roleName: roles.name,
        workspaceId: workspaceMembers.workspaceId,
        workspaceName: workspaces.name,
        teamId: workspaceMembers.teamId,
        teamName: teams.name,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(memberWhere)
      .limit(1);

    if (!member) {
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: "",
        team: null,
        teamId: null,
        workspaceId: "",
        permissions: [],
        emailVerified: user.emailVerified,
        avatar: user.avatar,
      };
    }

    console.log("🔵 getUserWithPermissions:", {
      userId,
      workspaceId: member.workspaceId,
      roleId: member.roleId,
      roleName: member.roleName,
    });

    // Get role permissions
    const rolePerms = await dbInstance
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, member.roleId));

    const permissionSet = new Set<string>();
    rolePerms.forEach((p: { name: string }) => permissionSet.add(p.name));

    console.log(
      `🔵 Role "${member.roleName}" default permissions:`,
      permissionSet.size,
    );

    // Get user-specific permission overrides
    const overrides = await dbInstance
      .select({ name: permissions.name, granted: userPermissions.granted })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(eq(userPermissions.userId, userId));

    overrides.forEach((override: { name: string; granted: boolean | null }) => {
      if (override.granted === true) {
        permissionSet.add(override.name);
      } else if (override.granted === false) {
        permissionSet.delete(override.name);
      }
    });

    const permissionsArray: string[] = Array.from(permissionSet);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: member.roleName,
      team: member.teamName || null,
      teamId: member.teamId || null,
      workspaceId: member.workspaceId,
      permissions: permissionsArray,
      emailVerified: user.emailVerified,
      avatar: user.avatar,
    };
  }
}
