import { and, asc, eq, inArray, like } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  permissions,
  rolePermissions,
  taskAssignees,
  tasks,
  teams,
  userPermissions,
  users,
  workspaceMembers,
} from "../../db/schema";
import {
  batchCanActorViewTasks,
  buildTaskVisibilityConditions,
  type TaskAccessActor,
} from "./task.access";

export const MAX_COMMENT_LENGTH = 4000;
export const MAX_MENTIONS_PER_COMMENT = 25;

const UUID_PATTERN =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const USER_TOKEN_REGEX = new RegExp(`@\\[user:(${UUID_PATTERN})\\]`, "gi");
const TEAM_TOKEN_REGEX = new RegExp(`@\\[team:(${UUID_PATTERN})\\]`, "gi");
const TASK_TOKEN_REGEX = new RegExp(`#\\[task:(${UUID_PATTERN})\\]`, "gi");
const EVERYONE_REGEX = /(^|[\s([{"'“‘«—–])@everyone(?=$|[\s.,!?;:)\]}"'”’»—–])/gi;
const ANY_TOKEN_REGEX = new RegExp(
  `(@\\[user:(${UUID_PATTERN})\\]|@\\[team:(${UUID_PATTERN})\\]|#\\[task:(${UUID_PATTERN}|restricted)\\]|(^|[\\s([{"'“‘«—–])(@everyone)(?=$|[\\s.,!?;:)\\]}"'”’»—–]))`,
  "gi",
);

export interface ParsedCommentMentions {
  userIds: string[];
  teamIds: string[];
  taskIds: string[];
  hasEveryone: boolean;
}

export interface CommentMentionDictionary {
  users: Record<string, { name: string }>;
  teams: Record<string, { name: string }>;
  tasks: Record<string, { title: string; status: string | null }>;
}

export interface CandidateTaskAccess {
  userId: string;
  name: string;
  avatar: string | null;
  teamId: string | null;
  teamName: string | null;
  permissions: Set<string>;
  canView: boolean;
  isAdmin: boolean;
  isManager: boolean;
}

export function getAuthorMentionCapabilities(actor: { permissions: string[] }) {
  const isAdmin = actor.permissions.includes("user_management");
  const isManager = actor.permissions.includes("team_management");
  return {
    isAdmin,
    isManager,
    canUseEveryone: isAdmin || isManager,
  };
}

/**
 * Parse canonical mention tokens from plain-text comment content.
 * Caps unique entity mentions (users + teams + tasks) at MAX_MENTIONS_PER_COMMENT.
 */
export function parseCommentMentions(content: string): ParsedCommentMentions {
  const text = String(content ?? "");
  const userSet = new Set<string>();
  const teamSet = new Set<string>();
  const taskSet = new Set<string>();
  let total = 0;

  const pushUnique = (set: Set<string>, rawId: string) => {
    const id = rawId.toLowerCase();
    if (set.has(id) || total >= MAX_MENTIONS_PER_COMMENT) return;
    set.add(id);
    total += 1;
  };

  let m: RegExpExecArray | null;
  USER_TOKEN_REGEX.lastIndex = 0;
  while ((m = USER_TOKEN_REGEX.exec(text)) !== null) {
    pushUnique(userSet, m[1]);
  }

  TEAM_TOKEN_REGEX.lastIndex = 0;
  while ((m = TEAM_TOKEN_REGEX.exec(text)) !== null) {
    pushUnique(teamSet, m[1]);
  }

  TASK_TOKEN_REGEX.lastIndex = 0;
  while ((m = TASK_TOKEN_REGEX.exec(text)) !== null) {
    pushUnique(taskSet, m[1]);
  }

  EVERYONE_REGEX.lastIndex = 0;
  const hasEveryone = EVERYONE_REGEX.test(text);

  return {
    userIds: Array.from(userSet),
    teamIds: Array.from(teamSet),
    taskIds: Array.from(taskSet),
    hasEveryone,
  };
}

/**
 * Batch-resolve active workspace members' effective permissions (role + user overrides)
 * and whether each candidate can view the given task. Matches authService.getUserWithPermissions
 * and task.access.ts canActorViewTask exactly.
 */
export async function getBatchTaskAccessForUsers(
  task: typeof tasks.$inferSelect,
  workspaceId: string,
  candidateUserIds?: string[],
): Promise<Map<string, CandidateTaskAccess>> {
  const result = new Map<string, CandidateTaskAccess>();
  if (candidateUserIds && candidateUserIds.length === 0) return result;

  const memberWhere = candidateUserIds
    ? and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(users.isActive, "Active"),
        inArray(workspaceMembers.userId, Array.from(new Set(candidateUserIds))),
      )
    : and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(users.isActive, "Active"),
      );

  const memberRows = await db
    .select({
      userId: users.id,
      name: users.name,
      avatar: users.avatar,
      roleId: workspaceMembers.roleId,
      teamId: workspaceMembers.teamId,
      teamName: teams.name,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
    .where(memberWhere)
    .orderBy(asc(users.name));

  if (memberRows.length === 0) return result;

  const userIds = memberRows.map((m) => m.userId);
  const roleIds = Array.from(new Set(memberRows.map((m) => m.roleId)));

  const [rolePermRows, overrideRows, extraAssigneeRows] = await Promise.all([
    db
      .select({
        roleId: rolePermissions.roleId,
        name: permissions.name,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(
        and(
          inArray(rolePermissions.roleId, roleIds),
          inArray(permissions.name, ["user_management", "team_management"]),
        ),
      ),
    db
      .select({
        userId: userPermissions.userId,
        name: permissions.name,
        granted: userPermissions.granted,
      })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(
        and(
          inArray(userPermissions.userId, userIds),
          inArray(permissions.name, ["user_management", "team_management"]),
        ),
      ),
    db
      .select({ userId: taskAssignees.userId })
      .from(taskAssignees)
      .where(
        and(
          eq(taskAssignees.taskId, task.id),
          inArray(taskAssignees.userId, userIds),
        ),
      ),
  ]);

  const permsByRole = new Map<string, Set<string>>();
  for (const rp of rolePermRows) {
    if (!permsByRole.has(rp.roleId)) permsByRole.set(rp.roleId, new Set());
    permsByRole.get(rp.roleId)!.add(rp.name);
  }

  const overridesByUser = new Map<string, Array<{ name: string; granted: boolean | null }>>();
  for (const ov of overrideRows) {
    if (!overridesByUser.has(ov.userId)) overridesByUser.set(ov.userId, []);
    overridesByUser.get(ov.userId)!.push({ name: ov.name, granted: ov.granted });
  }

  const extraAssignees = new Set(extraAssigneeRows.map((r) => r.userId));

  for (const m of memberRows) {
    const permSet = new Set<string>(permsByRole.get(m.roleId) || []);
    for (const ov of overridesByUser.get(m.userId) || []) {
      if (ov.granted === true) permSet.add(ov.name);
      else if (ov.granted === false) permSet.delete(ov.name);
    }

    const isAdmin = permSet.has("user_management");
    const isManager = permSet.has("team_management");
    const isTeamManagerOfTask =
      isManager && !!m.teamId && task.teamId === m.teamId;
    const isCreator = task.createdById === m.userId;
    const isAssignee =
      task.assigneeId === m.userId || extraAssignees.has(m.userId);
    const canView = isAdmin || isTeamManagerOfTask || isCreator || isAssignee;

    result.set(m.userId, {
      userId: m.userId,
      name: m.name,
      avatar: m.avatar || null,
      teamId: m.teamId || null,
      teamName: m.teamName || null,
      permissions: permSet,
      canView,
      isAdmin,
      isManager,
    });
  }

  return result;
}

/**
 * Determine which workspace members are allowed to use @everyone.
 * Used on read so @everyone only highlights as a broadcast pill when posted
 * by an Admin or Team Manager.
 */
export async function getAuthorsEveryoneCapabilityMap(
  workspaceId: string,
  authorIds: string[],
): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const memberRows = await db
    .select({
      userId: workspaceMembers.userId,
      roleId: workspaceMembers.roleId,
    })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        inArray(workspaceMembers.userId, uniqueIds),
      ),
    );

  if (memberRows.length === 0) return map;
  const roleIds = Array.from(new Set(memberRows.map((m) => m.roleId)));

  const [rolePermRows, overrideRows] = await Promise.all([
    db
      .select({ roleId: rolePermissions.roleId, name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(
        and(
          inArray(rolePermissions.roleId, roleIds),
          inArray(permissions.name, ["user_management", "team_management"]),
        ),
      ),
    db
      .select({
        userId: userPermissions.userId,
        name: permissions.name,
        granted: userPermissions.granted,
      })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(
        and(
          inArray(userPermissions.userId, uniqueIds),
          inArray(permissions.name, ["user_management", "team_management"]),
        ),
      ),
  ]);

  const roleHasCap = new Map<string, Set<string>>();
  for (const rp of rolePermRows) {
    if (!roleHasCap.has(rp.roleId)) roleHasCap.set(rp.roleId, new Set());
    roleHasCap.get(rp.roleId)!.add(rp.name);
  }
  const ovByUser = new Map<string, Array<{ name: string; granted: boolean | null }>>();
  for (const ov of overrideRows) {
    if (!ovByUser.has(ov.userId)) ovByUser.set(ov.userId, []);
    ovByUser.get(ov.userId)!.push({ name: ov.name, granted: ov.granted });
  }

  for (const m of memberRows) {
    const perms = new Set<string>(roleHasCap.get(m.roleId) || []);
    for (const ov of ovByUser.get(m.userId) || []) {
      if (ov.granted === true) perms.add(ov.name);
      else if (ov.granted === false) perms.delete(ov.name);
    }
    map.set(m.userId, perms.has("user_management") || perms.has("team_management"));
  }
  return map;
}

/**
 * Build viewer-safe mention dictionary for a list of comment texts.
 * Inaccessible or cross-workspace tasks are strictly omitted from `tasks`.
 */
export async function buildMentionDictionaryForViewer(
  contents: string[],
  actor: TaskAccessActor,
): Promise<CommentMentionDictionary> {
  const userIds = new Set<string>();
  const teamIds = new Set<string>();
  const taskIds = new Set<string>();

  for (const content of contents) {
    const parsed = parseCommentMentions(content);
    for (const id of parsed.userIds) userIds.add(id);
    for (const id of parsed.teamIds) teamIds.add(id);
    for (const id of parsed.taskIds) taskIds.add(id);
  }

  const dict: CommentMentionDictionary = {
    users: {},
    teams: {},
    tasks: {},
  };

  const [userRows, teamRows, taskRows] = await Promise.all([
    userIds.size > 0
      ? db
          .select({ id: users.id, name: users.name })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(
            and(
              eq(workspaceMembers.workspaceId, actor.workspaceId),
              inArray(users.id, Array.from(userIds)),
            ),
          )
      : Promise.resolve([]),
    teamIds.size > 0
      ? db
          .select({ id: teams.id, name: teams.name })
          .from(teams)
          .where(
            and(
              eq(teams.workspaceId, actor.workspaceId),
              inArray(teams.id, Array.from(teamIds)),
            ),
          )
      : Promise.resolve([]),
    taskIds.size > 0
      ? db
          .select()
          .from(tasks)
          .where(
            and(
              eq(tasks.workspaceId, actor.workspaceId),
              inArray(tasks.id, Array.from(taskIds)),
            ),
          )
      : Promise.resolve([]),
  ]);

  for (const u of userRows) dict.users[u.id.toLowerCase()] = { name: u.name };
  for (const t of teamRows) dict.teams[t.id.toLowerCase()] = { name: t.name };

  if (taskRows.length > 0) {
    const accessMap = await batchCanActorViewTasks(taskRows, actor);
    for (const tRow of taskRows) {
      if (accessMap.get(tRow.id)?.canView) {
        dict.tasks[tRow.id.toLowerCase()] = {
          title: tRow.title,
          status: tRow.status || null,
        };
      }
    }
  }

  return dict;
}

/**
 * Redact inaccessible #[task:<uuid>] tokens so hidden task UUIDs never leave the server.
 */
export function redactHiddenTaskTokens(
  content: string,
  allowedTaskMap: Record<string, { title: string; status: string | null }>,
): string {
  return String(content ?? "").replace(
    new RegExp(`#\\[task:(${UUID_PATTERN})\\]`, "gi"),
    (full, id: string) => {
      return allowedTaskMap[id.toLowerCase()] ? full : "#[task:restricted]";
    },
  );
}

/**
 * Format canonical comment tokens into readable plain text for emails,
 * notifications, copy-to-clipboard, and activity logs. Never leaks hidden task titles.
 */
export function formatCommentForPlainText(
  content: string,
  dict: CommentMentionDictionary,
): string {
  return String(content ?? "").replace(
    new RegExp(ANY_TOKEN_REGEX.source, "gi"),
    (full, _whole, userId, teamId, taskId, everyonePrefix, everyoneToken) => {
      if (userId) {
        const u = dict.users[String(userId).toLowerCase()];
        return u ? `@${u.name}` : "@member";
      }
      if (teamId) {
        const t = dict.teams[String(teamId).toLowerCase()];
        return t ? `@${t.name}` : "@team";
      }
      if (taskId) {
        const lower = String(taskId).toLowerCase();
        if (lower === "restricted") return "Restricted task";
        const task = dict.tasks[lower];
        return task ? `#${task.title}` : "Restricted task";
      }
      if (everyoneToken) {
        return `${everyonePrefix || ""}${everyoneToken}`;
      }
      return full;
    },
  );
}

/**
 * Return autocomplete suggestions for `@` or `#` strictly scoped to actor's workspace.
 * - `@`: offers ALL active workspace members (marking `hasTaskAccess: false` if they cannot view this task),
 *   teams visible to actor, and `@everyone` only for Admin (user_management) or Team Manager (team_management).
 * - `#`: offers ONLY tasks matching `buildTaskVisibilityConditions(actor)` (no hidden tasks or events).
 */
export async function getCommentMentionSuggestions(
  task: typeof tasks.$inferSelect,
  actor: TaskAccessActor,
  trigger: "@" | "#",
  query: string,
) {
  const q = String(query ?? "").trim().slice(0, 80);
  const qLower = q.toLowerCase();

  if (trigger === "#") {
    const conditions = buildTaskVisibilityConditions(actor);
    if (q) {
      conditions.push(like(tasks.title, `%${q}%`));
    }
    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        parentTaskId: tasks.parentTaskId,
      })
      .from(tasks)
      .where(and(...conditions))
      .limit(10);

    return {
      trigger: "#" as const,
      users: [],
      teams: [],
      everyone: null,
      tasks: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status || "TODO",
        priority: r.priority || "MEDIUM",
        isSubtask: Boolean(r.parentTaskId),
      })),
    };
  }

  // trigger === "@"
  const caps = getAuthorMentionCapabilities(actor);
  const accessMap = await getBatchTaskAccessForUsers(task, actor.workspaceId);

  const userList = Array.from(accessMap.values())
    .filter((u) => {
      if (!qLower) return true;
      return (
        u.name.toLowerCase().includes(qLower) ||
        (u.teamName && u.teamName.toLowerCase().includes(qLower))
      );
    })
    .sort((a, b) => {
      // Put self last, then viewers before non-viewers, then alphabetical
      if (a.userId === actor.id && b.userId !== actor.id) return 1;
      if (b.userId === actor.id && a.userId !== actor.id) return -1;
      if (a.canView !== b.canView) return a.canView ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 15)
    .map((u) => ({
      id: u.userId,
      name: u.name,
      avatar: u.avatar,
      teamName: u.teamName,
      hasTaskAccess: u.canView,
    }));

  // Teams: Admin sees all workspace teams; managers/members see their own team + current task's team
  const teamConditions = [eq(teams.workspaceId, actor.workspaceId)];
  if (!caps.isAdmin) {
    const allowedTeamIds = Array.from(
      new Set([actor.teamId, task.teamId].filter((id): id is string => Boolean(id))),
    );
    if (allowedTeamIds.length > 0) {
      teamConditions.push(inArray(teams.id, allowedTeamIds));
    } else {
      teamConditions.push(eq(teams.id, "__none__"));
    }
  }
  const teamRows = await db
    .select({ id: teams.id, name: teams.name, color: teams.color })
    .from(teams)
    .where(and(...teamConditions))
    .orderBy(asc(teams.name));

  const filteredTeams = teamRows
    .filter((t) => (!qLower ? true : t.name.toLowerCase().includes(qLower)))
    .slice(0, 10)
    .map((t) => ({ id: t.id, name: t.name, color: t.color || null }));

  const showEveryone =
    caps.canUseEveryone && (!qLower || "everyone".startsWith(qLower) || "all".startsWith(qLower));

  return {
    trigger: "@" as const,
    users: userList,
    teams: filteredTeams,
    everyone: showEveryone
      ? {
          scope: caps.isAdmin ? "workspace" : "team",
          label: caps.isAdmin
            ? "Everyone who can view this task"
            : "Your team members who can view this task",
        }
      : null,
    tasks: [],
  };
}

/**
 * Resolve verified mention recipients who can actually view this task.
 * - Never grants access
 * - Never includes author
 * - Never includes inactive users or other workspaces
 * - @everyone honored ONLY for Admin (workspace viewers) or Team Manager (own team viewers)
 */
export async function resolveVerifiedMentionRecipients(
  task: typeof tasks.$inferSelect,
  actor: TaskAccessActor,
  parsed: ParsedCommentMentions,
): Promise<string[]> {
  const caps = getAuthorMentionCapabilities(actor);
  const needsAllMembers =
    (parsed.hasEveryone && caps.canUseEveryone) || parsed.teamIds.length > 0;

  if (
    !needsAllMembers &&
    parsed.userIds.length === 0
  ) {
    return [];
  }

  const accessMap = await getBatchTaskAccessForUsers(
    task,
    actor.workspaceId,
    needsAllMembers ? undefined : parsed.userIds,
  );

  const candidates = new Set<string>();

  // 1. Direct @user mentions
  for (const uid of parsed.userIds) {
    if (accessMap.has(uid)) candidates.add(uid);
  }

  // 2. @team mentions (non-Admin can only mention own team or task's team)
  if (parsed.teamIds.length > 0) {
    const allowedTeams = new Set(
      parsed.teamIds.filter((tid) => {
        if (caps.isAdmin) return true;
        return (
          (actor.teamId && tid === actor.teamId.toLowerCase()) ||
          (task.teamId && tid === task.teamId.toLowerCase())
        );
      }),
    );
    if (allowedTeams.size > 0) {
      for (const m of accessMap.values()) {
        if (m.teamId && allowedTeams.has(m.teamId.toLowerCase())) {
          candidates.add(m.userId);
        }
      }
    }
  }

  // 3. @everyone (strictly Admin or Team Manager)
  if (parsed.hasEveryone && caps.canUseEveryone) {
    for (const m of accessMap.values()) {
      if (caps.isAdmin) {
        candidates.add(m.userId);
      } else if (
        caps.isManager &&
        actor.teamId &&
        m.teamId === actor.teamId
      ) {
        candidates.add(m.userId);
      }
    }
  }

  // 4. Strictly enforce task view access & never notify author
  const verified: string[] = [];
  for (const uid of candidates) {
    if (uid === actor.id) continue;
    if (accessMap.get(uid)?.canView) {
      verified.push(uid);
    }
  }
  return verified;
}

/**
 * Given a list of recipient IDs and parsed task tokens referenced in a comment,
 * return each recipient's safe `CommentMentionDictionary` so hidden `#task` titles
 * are NEVER included in any recipient's bell notification or email.
 */
export async function buildMentionDictionariesForRecipients(
  content: string,
  workspaceId: string,
  recipientIds: string[],
): Promise<{
  baseDict: {
    users: Record<string, { name: string }>;
    teams: Record<string, { name: string }>;
  };
  taskRows: Array<typeof tasks.$inferSelect>;
  recipientTaskAccess: Map<string, Set<string>>;
}> {
  const parsed = parseCommentMentions(content);

  const [userRows, teamRows, taskRows] = await Promise.all([
    parsed.userIds.length > 0
      ? db
          .select({ id: users.id, name: users.name })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(
            and(
              eq(workspaceMembers.workspaceId, workspaceId),
              inArray(users.id, parsed.userIds),
            ),
          )
      : Promise.resolve([]),
    parsed.teamIds.length > 0
      ? db
          .select({ id: teams.id, name: teams.name })
          .from(teams)
          .where(
            and(
              eq(teams.workspaceId, workspaceId),
              inArray(teams.id, parsed.teamIds),
            ),
          )
      : Promise.resolve([]),
    parsed.taskIds.length > 0
      ? db
          .select()
          .from(tasks)
          .where(
            and(
              eq(tasks.workspaceId, workspaceId),
              inArray(tasks.id, parsed.taskIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const baseDict = {
    users: {} as Record<string, { name: string }>,
    teams: {} as Record<string, { name: string }>,
  };
  for (const u of userRows) baseDict.users[u.id.toLowerCase()] = { name: u.name };
  for (const t of teamRows) baseDict.teams[t.id.toLowerCase()] = { name: t.name };

  const recipientTaskAccess = new Map<string, Set<string>>();
  for (const uid of recipientIds) recipientTaskAccess.set(uid, new Set());

  if (taskRows.length > 0 && recipientIds.length > 0) {
    // Load permissions for recipients in one batch using the first task just for role/team/perms lookup
    const firstAccessMap = await getBatchTaskAccessForUsers(
      taskRows[0],
      workspaceId,
      recipientIds,
    );
    const extraRows = await db
      .select({ taskId: taskAssignees.taskId, userId: taskAssignees.userId })
      .from(taskAssignees)
      .where(
        and(
          inArray(
            taskAssignees.taskId,
            taskRows.map((t) => t.id),
          ),
          inArray(taskAssignees.userId, recipientIds),
        ),
      );
    const extraSet = new Set(extraRows.map((r) => `${r.userId}:${r.taskId}`));

    for (const uid of recipientIds) {
      const m = firstAccessMap.get(uid);
      if (!m) continue;
      for (const tRow of taskRows) {
        const isTeamMgr = m.isManager && !!m.teamId && tRow.teamId === m.teamId;
        const canView =
          m.isAdmin ||
          isTeamMgr ||
          tRow.createdById === uid ||
          tRow.assigneeId === uid ||
          extraSet.has(`${uid}:${tRow.id}`);
        if (canView) {
          recipientTaskAccess.get(uid)!.add(tRow.id.toLowerCase());
        }
      }
    }
  }

  return { baseDict, taskRows, recipientTaskAccess };
}
