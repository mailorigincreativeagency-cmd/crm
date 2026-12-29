import { z } from "zod";
import { and, eq, gte, isNull } from "drizzle-orm";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { db } from "../../db/drizzle";
import { leaves, taskComments, tasks, userEvents } from "../../db/schema";
import { TaskService } from "../tasks/task.service";
import { parseCommentMentions } from "../tasks/comment-mentions";
import { UserEventService } from "../events/user-event.service";
import { LeaveService } from "../leaves/leave.service";
import { mcpSettingsService } from "./mcp.settings.service";
import {
  checkMcpWriteDailyCap,
  checkMcpWriteRateLimit,
} from "./mcp.rateLimit";
import {
  executeWithIdempotency,
  IdempotencyConflictError,
} from "./mcp.idempotency";
import { runWithMcpContext } from "./mcp.context";
import { logMcpAudit } from "./mcp.audit";
import { sanitizeUntrustedText } from "./mcp.security";
import type { VerifiedMcpPrincipal } from "./mcp.oauth.service";
import type { TaskAccessActor } from "../tasks/task.access";

const taskService = new TaskService();
const userEventService = new UserEventService();
const leaveService = new LeaveService();

const CREATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const UPDATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function toActor(p: VerifiedMcpPrincipal): TaskAccessActor {
  return {
    id: p.userId,
    workspaceId: p.workspaceId,
    permissions: p.permissions,
    teamId: p.teamId,
  };
}

function wrapWriteResult(data: unknown, meta?: { deduplicated?: boolean; recoveredExisting?: boolean }) {
  const payload = {
    untrustedUserData: true,
    ...(meta?.deduplicated ? { deduplicated: true } : {}),
    ...(meta?.recoveredExisting ? { recoveredExisting: true } : {}),
    data,
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  };
}

function toolError(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

async function runAuditedWrite<T>(params: {
  principal: VerifiedMcpPrincipal;
  toolName: string;
  ipAddress: string | undefined;
  explicitKey?: string;
  canonicalArgs: Record<string, unknown>;
  safeToAutoRetryIfStuck: boolean;
  checkAlreadySaved?: (attemptStartedAt: Date) => Promise<{
    entityType: string;
    entityId: string;
    data: T;
  } | null>;
  execute: () => Promise<{
    entityType: string;
    entityId: string;
    data: T;
  }>;
  changedFields?: string[];
}) {
  const { principal, toolName, ipAddress } = params;

  // Live re-check of scope and both write kill switches
  const hasWriteScope = principal.scope.split(/\s+/).includes("mcp:write");
  const writesOn = hasWriteScope
    ? await mcpSettingsService.isWorkspaceWritesEnabled(principal.workspaceId)
    : false;
  if (!hasWriteScope || !writesOn) {
    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName,
      actionType: "write",
      outcome: "denied",
      details: { reason: !hasWriteScope ? "missing_write_scope" : "writes_disabled" },
      ipAddress: ipAddress ?? null,
    });
    return toolError(
      !hasWriteScope
        ? "Write access was not granted for this AI app connection. Reconnect with write access enabled."
        : "AI app write actions are currently disabled by the server or your workspace Admin.",
    );
  }

  // Per-user burst rate limit (10 writes / min)
  const burst = checkMcpWriteRateLimit(principal.userId);
  if (!burst.allowed) {
    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName,
      actionType: "write",
      outcome: "rate_limited",
      details: { limit: "per_minute", retryAfterSeconds: burst.retryAfterSeconds },
      ipAddress: ipAddress ?? null,
    });
    return toolError(
      `Write rate limit reached (10/min). Please retry in ${burst.retryAfterSeconds}s.`,
    );
  }

  // Per-user daily cap (100 writes / 24h)
  const daily = await checkMcpWriteDailyCap(principal.workspaceId, principal.userId);
  if (!daily.allowed) {
    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName,
      actionType: "write",
      outcome: "rate_limited",
      details: { limit: "daily_cap", used: daily.used, max: daily.max },
      ipAddress: ipAddress ?? null,
    });
    return toolError(
      `Daily AI write cap reached (${daily.used}/${daily.max} in the last 24 hours).`,
    );
  }

  try {
    const result = await executeWithIdempotency({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      toolName,
      explicitKey: params.explicitKey,
      canonicalArgs: params.canonicalArgs,
      safeToAutoRetryIfStuck: params.safeToAutoRetryIfStuck,
      checkAlreadySaved: params.checkAlreadySaved,
      execute: () =>
        runWithMcpContext(
          {
            aiAppName: principal.aiAppName,
            clientIdHash: principal.clientIdHash,
          },
          params.execute,
        ),
    });

    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName,
      actionType: "write",
      entityType: result.entityType,
      entityId: result.entityId,
      outcome: result.deduplicated ? "replayed" : "ok",
      details: {
        deduplicated: result.deduplicated,
        recoveredExisting: result.recoveredExisting,
        ...(params.changedFields ? { changedFields: params.changedFields } : {}),
      },
      ipAddress: ipAddress ?? null,
    });

    return wrapWriteResult(result.data, {
      deduplicated: result.deduplicated,
      recoveredExisting: result.recoveredExisting,
    });
  } catch (err: any) {
    if (err instanceof IdempotencyConflictError) {
      await logMcpAudit({
        workspaceId: principal.workspaceId,
        userId: principal.userId,
        clientIdHash: principal.clientIdHash,
        aiAppName: principal.aiAppName,
        toolName,
        actionType: "write",
        outcome: err.outcome,
        details: { message: err.message.slice(0, 200) },
        ipAddress: ipAddress ?? null,
      });
      return toolError(err.message);
    }

    const status = err?.statusCode || err?.status || 500;
    const outcome = status === 403 || status === 404 ? "denied" : "error";
    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName,
      actionType: "write",
      outcome,
      details: { message: String(err?.message || "Write error").slice(0, 200) },
      ipAddress: ipAddress ?? null,
    });
    const safeMsg =
      status === 403
        ? "Forbidden: you do not have permission for this action."
        : status === 404
          ? "Not found or you do not have access to this resource."
          : sanitizeUntrustedText(err?.message || "Write action failed.", 240) ||
            "Write action failed.";
    return toolError(safeMsg);
  }
}

/**
 * Register the 6 Stage 2 write tools.
 * NO delete, NO approvals, NO payments, NO user/role changes, NO punch in/out.
 * Reuses existing TaskFlow services (single write path) inside AsyncLocalStorage
 * so Activity Logs automatically record "via <AI app>".
 */
export function registerStage2WriteTools(
  server: McpServer,
  principal: VerifiedMcpPrincipal,
  ipAddress?: string,
): void {
  const actor = toActor(principal);

  // 1. create_task
  server.registerTool(
    "create_task",
    {
      title: "Create Task",
      description:
        "Create a new top-level task in the workspace. Use list_members / list_teams first to resolve exact IDs; ask the user if a name matches more than one result.",
      inputSchema: {
        title: z.string().min(1).max(200),
        description: z.string().max(4000).optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
        status: z
          .enum(["TODO", "IN_PROGRESS", "REVIEW", "ON_HOLD", "DONE", "CANCELLED"])
          .default("TODO"),
        teamId: z.string().max(36).optional(),
        assigneeIds: z.array(z.string().max(36)).max(20).optional(),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: CREATE_ANNOTATIONS,
    },
    async (args: {
      title: string;
      description?: string;
      priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
      status?: "TODO" | "IN_PROGRESS" | "REVIEW" | "ON_HOLD" | "DONE" | "CANCELLED";
      teamId?: string;
      assigneeIds?: string[];
      dueDate?: string;
      idempotencyKey?: string;
    }) => {
      const cleanTitle = args.title.trim();
      const input = {
        title: cleanTitle,
        description: args.description,
        priority: args.priority || "MEDIUM",
        status: args.status || "TODO",
        teamId: args.teamId,
        assigneeIds: args.assigneeIds,
        dueDate: args.dueDate,
      };
      return runAuditedWrite<Record<string, unknown>>({
        principal,
        toolName: "create_task",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: input,
        safeToAutoRetryIfStuck: false,
        changedFields: Object.keys(input).filter((k) => (input as any)[k] !== undefined),
        checkAlreadySaved: async (attemptStartedAt) => {
          const [found] = await db
            .select({
              id: tasks.id,
              title: tasks.title,
              status: tasks.status,
              priority: tasks.priority,
              dueDate: tasks.dueDate,
            })
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, principal.workspaceId),
                eq(tasks.createdById, principal.userId),
                eq(tasks.title, cleanTitle),
                isNull(tasks.parentTaskId),
                gte(tasks.createdAt, attemptStartedAt),
              ),
            )
            .limit(1);
          if (!found) return null;
          return {
            entityType: "task",
            entityId: found.id,
            data: {
              id: found.id,
              title: sanitizeUntrustedText(found.title, 300),
              status: found.status,
              priority: found.priority,
              dueDate: found.dueDate ?? null,
            },
          };
        },
        execute: async () => {
          const res: any = await taskService.createTask(
            input,
            principal.workspaceId,
            principal.userId,
            principal.permissions,
            ipAddress,
          );
          const taskId = String(res.taskId);
          return {
            entityType: "task",
            entityId: taskId,
            data: {
              id: taskId,
              title: sanitizeUntrustedText(cleanTitle, 300),
              status: input.status,
              priority: input.priority,
              dueDate: input.dueDate ?? null,
            },
          };
        },
      });
    },
  );

  // 2. create_subtask
  server.registerTool(
    "create_subtask",
    {
      title: "Create Sub-task",
      description:
        "Add a sub-task under an existing top-level task (one level only). Follows the same permissions as the web app (parent creator, parent assignee, or Admin).",
      inputSchema: {
        parentTaskId: z.string().min(1).max(36),
        title: z.string().min(1).max(200),
        description: z.string().max(4000).optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        status: z
          .enum(["TODO", "IN_PROGRESS", "REVIEW", "ON_HOLD", "DONE", "CANCELLED"])
          .optional(),
        assigneeIds: z.array(z.string().max(36)).max(20).optional(),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: CREATE_ANNOTATIONS,
    },
    async (args: {
      parentTaskId: string;
      title: string;
      description?: string;
      priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
      status?: "TODO" | "IN_PROGRESS" | "REVIEW" | "ON_HOLD" | "DONE" | "CANCELLED";
      assigneeIds?: string[];
      dueDate?: string;
      idempotencyKey?: string;
    }) => {
      const cleanTitle = args.title.trim();
      const subInput = {
        title: cleanTitle,
        description: args.description,
        priority: args.priority,
        status: args.status,
        assigneeIds: args.assigneeIds,
        dueDate: args.dueDate,
      };
      return runAuditedWrite<Record<string, unknown>>({
        principal,
        toolName: "create_subtask",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: { parentTaskId: args.parentTaskId, ...subInput },
        safeToAutoRetryIfStuck: false,
        changedFields: ["parentTaskId", ...Object.keys(subInput).filter((k) => (subInput as any)[k] !== undefined)],
        checkAlreadySaved: async (attemptStartedAt) => {
          const [found] = await db
            .select({
              id: tasks.id,
              title: tasks.title,
              status: tasks.status,
              priority: tasks.priority,
              dueDate: tasks.dueDate,
              parentTaskId: tasks.parentTaskId,
            })
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, principal.workspaceId),
                eq(tasks.createdById, principal.userId),
                eq(tasks.parentTaskId, args.parentTaskId),
                eq(tasks.title, cleanTitle),
                gte(tasks.createdAt, attemptStartedAt),
              ),
            )
            .limit(1);
          if (!found) return null;
          return {
            entityType: "task",
            entityId: found.id,
            data: {
              id: found.id,
              parentTaskId: found.parentTaskId || args.parentTaskId,
              title: sanitizeUntrustedText(found.title, 300),
              status: found.status,
              priority: found.priority,
              dueDate: found.dueDate ?? null,
            },
          };
        },
        execute: async () => {
          const res: any = await taskService.createSubtask(
            args.parentTaskId,
            subInput,
            actor,
            ipAddress,
          );
          const created = res.data || res;
          return {
            entityType: "task",
            entityId: String(created.id),
            data: {
              id: String(created.id),
              parentTaskId: args.parentTaskId,
              title: sanitizeUntrustedText(created.title ?? cleanTitle, 300),
              status: created.status,
              priority: created.priority,
              dueDate: created.dueDate ?? null,
              ...(res.warning ? { warning: res.warning } : {}),
            },
          };
        },
      });
    },
  );

  // 3. update_task (STRICTLY status, dueDate, priority, assigneeIds ONLY; destructiveHint=true)
  server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Update ONLY status, dueDate, priority, or assigneeIds on an existing visible task or sub-task. Title, description, team, and parent cannot be changed via AI apps.",
      inputSchema: {
        taskId: z.string().min(1).max(36),
        status: z
          .enum(["TODO", "IN_PROGRESS", "REVIEW", "ON_HOLD", "DONE", "CANCELLED"])
          .optional(),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        assigneeIds: z.array(z.string().max(36)).max(20).optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: UPDATE_ANNOTATIONS,
    },
    async (args: {
      taskId: string;
      status?: "TODO" | "IN_PROGRESS" | "REVIEW" | "ON_HOLD" | "DONE" | "CANCELLED";
      dueDate?: string;
      priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
      assigneeIds?: string[];
      idempotencyKey?: string;
    }) => {
      // Strictly construct allowlisted patch (never forward extra keys)
      const patch: {
        status?: string;
        dueDate?: string;
        priority?: string;
        assigneeIds?: string[];
      } = {};
      if (args.status !== undefined) patch.status = args.status;
      if (args.dueDate !== undefined) patch.dueDate = args.dueDate;
      if (args.priority !== undefined) patch.priority = args.priority;
      if (args.assigneeIds !== undefined) patch.assigneeIds = args.assigneeIds;

      if (Object.keys(patch).length === 0) {
        return toolError(
          "Provide at least one field to update: status, dueDate, priority, or assigneeIds.",
        );
      }

      return runAuditedWrite({
        principal,
        toolName: "update_task",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: { taskId: args.taskId, ...patch },
        safeToAutoRetryIfStuck: true,
        changedFields: Object.keys(patch),
        execute: async () => {
          const res: any = await taskService.updateTask(
            args.taskId,
            patch,
            principal.userId,
            principal.permissions,
            principal.workspaceId,
            principal.teamId,
            ipAddress,
          );
          const fresh = await taskService.getTaskById(args.taskId, actor);
          return {
            entityType: "task",
            entityId: args.taskId,
            data: {
              id: fresh.id,
              title: sanitizeUntrustedText(fresh.title, 300),
              status: fresh.status,
              priority: fresh.priority,
              dueDate: fresh.dueDate ?? null,
              ...(res.warning ? { warning: res.warning } : {}),
            },
          };
        },
      });
    },
  );

  // 4. add_task_comment (@everyone is strictly BLOCKED through MCP!)
  server.registerTool(
    "add_task_comment",
    {
      title: "Add Task Comment",
      description:
        "Post a plain-text comment on a task the user can view. Mentions (@[user:<id>], @[team:<id>], #[task:<id>]) work with existing privacy checks, but @everyone is blocked via AI apps.",
      inputSchema: {
        taskId: z.string().min(1).max(36),
        content: z.string().min(1).max(2000),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: CREATE_ANNOTATIONS,
    },
    async (args: {
      taskId: string;
      content: string;
      idempotencyKey?: string;
    }) => {
      const clean = args.content.trim();
      if (!clean) {
        return toolError("Comment content is required.");
      }
      // Explicitly block @everyone broadcasts via MCP even for Admin/Manager accounts
      if (parseCommentMentions(clean).hasEveryone) {
        await logMcpAudit({
          workspaceId: principal.workspaceId,
          userId: principal.userId,
          clientIdHash: principal.clientIdHash,
          aiAppName: principal.aiAppName,
          toolName: "add_task_comment",
          actionType: "write",
          entityType: "task",
          entityId: args.taskId,
          outcome: "denied",
          details: { reason: "everyone_mention_blocked" },
          ipAddress: ipAddress ?? null,
        });
        return toolError(
          "@everyone mentions are not allowed through AI apps. Mention specific users or teams instead.",
        );
      }

      return runAuditedWrite({
        principal,
        toolName: "add_task_comment",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: { taskId: args.taskId, content: clean },
        safeToAutoRetryIfStuck: false,
        changedFields: ["comment"],
        checkAlreadySaved: async (attemptStartedAt) => {
          const [found] = await db
            .select({ id: taskComments.id, content: taskComments.content })
            .from(taskComments)
            .where(
              and(
                eq(taskComments.taskId, args.taskId),
                eq(taskComments.userId, principal.userId),
                eq(taskComments.content, clean),
                gte(taskComments.createdAt, attemptStartedAt),
              ),
            )
            .limit(1);
          if (!found) return null;
          return {
            entityType: "task_comment",
            entityId: found.id,
            data: {
              id: found.id,
              taskId: args.taskId,
              content: sanitizeUntrustedText(found.content, 2000),
            },
          };
        },
        execute: async () => {
          const created: any = await taskService.createComment(
            args.taskId,
            actor,
            clean,
            ipAddress,
          );
          return {
            entityType: "task_comment",
            entityId: created.id,
            data: {
              id: created.id,
              taskId: args.taskId,
              content: sanitizeUntrustedText(created.content, 2000),
            },
          };
        },
      });
    },
  );

  // 5. create_calendar_event
  server.registerTool(
    "create_calendar_event",
    {
      title: "Create Calendar Event",
      description:
        "Create a private calendar event visible only to the creator and invited members. Cannot schedule events in the past.",
      inputSchema: {
        title: z.string().min(1).max(160),
        description: z.string().max(2000).optional(),
        eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        isAllDay: z.boolean().default(false),
        startTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
          .optional(),
        endTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
          .optional(),
        reminderMinutes: z
          .union([z.literal(15), z.literal(30), z.literal(60), z.literal(1440), z.null()])
          .optional(),
        inviteeIds: z.array(z.string().max(36)).max(30).optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: CREATE_ANNOTATIONS,
    },
    async (args: {
      title: string;
      description?: string;
      eventDate: string;
      isAllDay?: boolean;
      startTime?: string;
      endTime?: string;
      reminderMinutes?: 15 | 30 | 60 | 1440 | null;
      inviteeIds?: string[];
      idempotencyKey?: string;
    }) => {
      const cleanTitle = args.title.trim();
      const input = {
        title: cleanTitle,
        description: args.description ?? null,
        eventDate: args.eventDate,
        isAllDay: Boolean(args.isAllDay),
        startTime: args.startTime ?? null,
        endTime: args.endTime ?? null,
        reminderMinutes: args.reminderMinutes === undefined ? 30 : args.reminderMinutes,
        inviteeIds: args.inviteeIds ?? [],
      };
      return runAuditedWrite({
        principal,
        toolName: "create_calendar_event",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: input,
        safeToAutoRetryIfStuck: false,
        changedFields: ["title", "eventDate", "isAllDay"],
        checkAlreadySaved: async (attemptStartedAt) => {
          const [found] = await db
            .select({
              id: userEvents.id,
              title: userEvents.title,
              eventDate: userEvents.eventDate,
              isAllDay: userEvents.isAllDay,
              startTime: userEvents.startTime,
              endTime: userEvents.endTime,
            })
            .from(userEvents)
            .where(
              and(
                eq(userEvents.workspaceId, principal.workspaceId),
                eq(userEvents.createdById, principal.userId),
                eq(userEvents.title, cleanTitle),
                eq(userEvents.eventDate, args.eventDate),
                gte(userEvents.createdAt, attemptStartedAt),
              ),
            )
            .limit(1);
          if (!found) return null;
          return {
            entityType: "event",
            entityId: found.id,
            data: {
              id: found.id,
              title: sanitizeUntrustedText(found.title, 200),
              eventDate: found.eventDate,
              isAllDay: Boolean(found.isAllDay),
              startTime: found.startTime ?? null,
              endTime: found.endTime ?? null,
            },
          };
        },
        execute: async () => {
          const res: any = await userEventService.createEvent(
            input,
            principal.workspaceId,
            principal.userId,
          );
          const created = res.data || res;
          return {
            entityType: "event",
            entityId: String(created.id),
            data: {
              id: String(created.id),
              title: sanitizeUntrustedText(created.title ?? cleanTitle, 200),
              eventDate: created.eventDate ?? args.eventDate,
              isAllDay: Boolean(created.isAllDay),
              startTime: created.startTime ?? null,
              endTime: created.endTime ?? null,
              ...(res.warning ? { warning: res.warning } : {}),
            },
          };
        },
      });
    },
  );

  // 6. apply_leave
  server.registerTool(
    "apply_leave",
    {
      title: "Apply for Leave",
      description:
        "Submit a leave request for the signed-in user. Use list_leave_types first to get the exact leaveTypeId.",
      inputSchema: {
        leaveTypeId: z.string().min(1).max(36),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reason: z.string().min(1).max(1000),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: CREATE_ANNOTATIONS,
    },
    async (args: {
      leaveTypeId: string;
      startDate: string;
      endDate: string;
      reason: string;
      idempotencyKey?: string;
    }) => {
      const cleanReason = args.reason.trim();
      const input = {
        userId: principal.userId,
        leaveTypeId: args.leaveTypeId,
        startDate: args.startDate,
        endDate: args.endDate,
        reason: cleanReason,
      };
      return runAuditedWrite({
        principal,
        toolName: "apply_leave",
        ipAddress,
        explicitKey: args.idempotencyKey,
        canonicalArgs: {
          leaveTypeId: args.leaveTypeId,
          startDate: args.startDate,
          endDate: args.endDate,
          reason: cleanReason,
        },
        safeToAutoRetryIfStuck: false,
        changedFields: ["leaveTypeId", "startDate", "endDate", "reason"],
        checkAlreadySaved: async (attemptStartedAt) => {
          const [found] = await db
            .select({
              id: leaves.id,
              startDate: leaves.startDate,
              endDate: leaves.endDate,
              status: leaves.status,
            })
            .from(leaves)
            .where(
              and(
                eq(leaves.workspaceId, principal.workspaceId),
                eq(leaves.userId, principal.userId),
                eq(leaves.leaveTypeId, args.leaveTypeId),
                eq(leaves.startDate, args.startDate),
                eq(leaves.endDate, args.endDate),
                gte(leaves.createdAt, attemptStartedAt),
              ),
            )
            .limit(1);
          if (!found) return null;
          return {
            entityType: "leave",
            entityId: found.id,
            data: {
              id: found.id,
              startDate: found.startDate,
              endDate: found.endDate,
              status: found.status,
            },
          };
        },
        execute: async () => {
          const res: any = await leaveService.createLeave(
            input,
            principal.workspaceId,
            ipAddress || "mcp",
          );
          const leaveId = String(res?.leaveId || res?.id || res?.data?.id || "");
          return {
            entityType: "leave",
            entityId: leaveId,
            data: {
              id: leaveId,
              startDate: args.startDate,
              endDate: args.endDate,
              status: "PENDING",
            },
          };
        },
      });
    },
  );
}
