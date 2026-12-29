import argon2 from "argon2";
import { AppError } from "../../utils/AppError";

export const ADMIN_ROLE_NAME = "Admin";

export function isAdminRoleName(roleName: string | null | undefined): boolean {
  return String(roleName ?? "").trim().toLowerCase() === ADMIN_ROLE_NAME.toLowerCase();
}

export function assertAdminActor(
  actorRole: string | null | undefined,
  actionDescription = "perform this action",
): void {
  if (!isAdminRoleName(actorRole)) {
    throw new AppError(
      `Only an Admin can ${actionDescription}.`,
      403,
      "ADMIN_ONLY",
    );
  }
}

export function assertCanAssignRole(params: {
  actorRole: string | null | undefined;
  targetRoleName: string;
}): void {
  if (isAdminRoleName(params.targetRoleName) && !isAdminRoleName(params.actorRole)) {
    throw new AppError(
      "Only an Admin can assign the Admin role.",
      403,
      "ADMIN_ONLY",
    );
  }
}

export function assertCanManageTargetUser(params: {
  actorRole: string | null | undefined;
  actorId: string;
  targetUserId: string;
  targetCurrentRoleName: string;
  changingRole?: boolean;
  changingPermissions?: boolean;
}): void {
  const {
    actorRole,
    actorId,
    targetUserId,
    targetCurrentRoleName,
    changingRole = false,
    changingPermissions = false,
  } = params;

  if (changingPermissions) {
    assertAdminActor(actorRole, "edit user permission overrides");
    if (targetUserId === actorId) {
      throw new AppError(
        "You cannot change your own permissions.",
        403,
        "CANNOT_MODIFY_OWN_PERMISSIONS",
      );
    }
  }

  if (changingRole && targetUserId === actorId) {
    throw new AppError(
      "You cannot change your own role.",
      403,
      "CANNOT_MODIFY_OWN_ROLE",
    );
  }

  if (isAdminRoleName(targetCurrentRoleName) && !isAdminRoleName(actorRole)) {
    throw new AppError(
      "Only an Admin can modify or delete an Admin account.",
      403,
      "ADMIN_ONLY",
    );
  }
}

export function assertCanModifyRole(params: {
  actorRole: string | null | undefined;
  actorRoleId?: string | null;
  targetRoleId: string;
  targetRoleName: string;
  targetIsSystem?: boolean | null;
  nextRoleName?: string;
}): void {
  assertAdminActor(params.actorRole, "create, edit, or delete roles and role permissions");

  if (params.targetIsSystem) {
    throw new AppError(
      "Cannot modify or delete system roles.",
      403,
      "SYSTEM_ROLE_PROTECTED",
    );
  }

  if (
    params.nextRoleName !== undefined &&
    isAdminRoleName(params.nextRoleName) &&
    !isAdminRoleName(params.targetRoleName)
  ) {
    throw new AppError(
      'The role name "Admin" is reserved.',
      403,
      "RESERVED_ROLE_NAME",
    );
  }

  if (params.actorRoleId && params.actorRoleId === params.targetRoleId) {
    throw new AppError(
      "You cannot modify or delete your own role.",
      403,
      "CANNOT_MODIFY_OWN_ROLE",
    );
  }
}

export function assertCanCreateRoleName(params: {
  actorRole: string | null | undefined;
  roleName: string;
}): void {
  assertAdminActor(params.actorRole, "create roles");

  if (isAdminRoleName(params.roleName)) {
    throw new AppError(
      'The role name "Admin" is reserved.',
      403,
      "RESERVED_ROLE_NAME",
    );
  }
}

export function assertNotLastActiveAdmin(params: {
  targetIsActiveAdmin: boolean;
  willLoseActiveAdmin: boolean;
  activeAdminCount: number;
}): void {
  if (
    params.targetIsActiveAdmin &&
    params.willLoseActiveAdmin &&
    params.activeAdminCount <= 1
  ) {
    throw new AppError(
      "Cannot demote, deactivate, or delete the last active Admin.",
      400,
      "LAST_ADMIN_REQUIRED",
    );
  }
}

/**
 * Safely verify a plain password against a stored Argon2 hash.
 * Returns false (never throws) for empty strings, placeholders, or malformed hashes.
 */
export async function verifyPasswordSafe(
  storedHash: string | null | undefined,
  plainPassword: string | null | undefined,
): Promise<boolean> {
  if (
    typeof storedHash !== "string" ||
    typeof plainPassword !== "string" ||
    storedHash.trim().length === 0 ||
    plainPassword.length === 0
  ) {
    return false;
  }

  if (!storedHash.startsWith("$argon2")) {
    return false;
  }

  try {
    return await argon2.verify(storedHash, plainPassword);
  } catch {
    return false;
  }
}
