// src/middleware/auth.middleware.ts
import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../utils/jwt";
import { AuthService } from "../modules/auth/auth.service";
import { teams, workspaceMembers } from "../db/schema";
import { eq, and } from "drizzle-orm";
import { db } from "../db/drizzle";
import { isAdminRoleName } from "../modules/roles/access-guards";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        workspaceId: string;
        roleId: string;
        role: string; // ✅ Added role name
        permissions: string[];
        emailVerified: boolean;
        userType: "INTERNAL" | "CLIENT";
        companyId: string | null;
        teamId?: string | null;
        team?: string | null;
      };
    }
  }
}

const authService = new AuthService();

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        error: "No token provided",
      });
    }

    const token = authHeader.replace("Bearer ", "");
    const decoded = verifyAccessToken(token);

    // Get workspace from header (frontend sends this after switching)
    const rawWorkspaceHeader = req.headers["x-workspace-id"];
    if (Array.isArray(rawWorkspaceHeader)) {
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: "Invalid workspace header",
      });
    }

    const headerWorkspaceId =
      typeof rawWorkspaceHeader === "string" && rawWorkspaceHeader.trim() !== ""
        ? rawWorkspaceHeader.trim()
        : undefined;

    const workspaceId = headerWorkspaceId || decoded.workspaceId;

    if (!workspaceId) {
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: "Workspace access is required",
      });
    }

    // Verify the user actually belongs to the requested workspace
    const [memberData] = await db
      .select({
        teamId: workspaceMembers.teamId,
        roleId: workspaceMembers.roleId,
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, decoded.userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!memberData) {
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: "You are not a member of this workspace",
      });
    }

    // Get user with permissions for the verified workspace
    const userWithPerms = await authService.getUserWithPermissions(
      decoded.userId,
      workspaceId,
    );

    if (!userWithPerms.workspaceId) {
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: "You are not a member of this workspace",
      });
    }

    // Get team name from the verified workspace membership
    let userTeamId: string | null = null;
    let userTeam: string | null = null;

    if (memberData.teamId) {
      userTeamId = memberData.teamId;

      const [teamData] = await db
        .select({ name: teams.name })
        .from(teams)
        .where(
          and(eq(teams.id, memberData.teamId), eq(teams.workspaceId, workspaceId)),
        )
        .limit(1);

      userTeam = teamData?.name || null;
    }

    req.user = {
      id: userWithPerms.id,
      email: userWithPerms.email,
      workspaceId: workspaceId,
      roleId: memberData.roleId,
      role: userWithPerms.role,
      permissions: userWithPerms.permissions,
      emailVerified: userWithPerms.emailVerified ?? false,
      userType: userWithPerms.userType,
      companyId: userWithPerms.companyId ?? null,
      teamId: userTeamId,
      team: userTeam,
    };

    next();
  } catch (error: any) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        error: "Token expired",
        code: "TOKEN_EXPIRED",
      });
    }

    return res.status(401).json({
      success: false,
      error: "Invalid token",
    });
  }
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }

    if (!req.user.permissions.includes(permission)) {
      console.log(`🔴 Permission denied: missing "${permission}"`);
      console.log(`🔴 User has:`, req.user.permissions);
      return res.status(403).json({
        success: false,
        error: "Forbidden",
        message: `You don't have permission: ${permission}`,
      });
    }

    next();
  };
}

export function requireInternalUser(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  // Default deny: only explicit INTERNAL accounts may access internal routes.
  if (req.user.userType !== "INTERNAL") {
    return res.status(403).json({
      success: false,
      error: "Forbidden",
      code: "INTERNAL_ONLY",
      message: "This resource is restricted to internal team members.",
    });
  }

  next();
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  if (!isAdminRoleName(req.user.role)) {
    return res.status(403).json({
      success: false,
      error: "Forbidden",
      code: "ADMIN_ONLY",
      message: "Only an Admin can perform this action.",
    });
  }

  next();
}

export function requireEmailVerified(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  if (!req.user.emailVerified) {
    return res.status(403).json({
      success: false,
      error: "Email not verified",
      message: "Please verify your email to access this resource",
    });
  }

  next();
}
