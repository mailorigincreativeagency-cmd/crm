// src/modules/workspaces/workspace.service.ts
import { db } from "../../db/drizzle";
import {
  workspaces,
  workspaceMembers,
} from "../../db/schema";
import { eq, and, desc, count, sql } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { ActivityService } from "../activity/activity.service";
import { mcpOAuthService } from "../mcp/mcp.oauth.service";
import { AppError } from "../../utils/AppError";

const activityService = new ActivityService();

export interface CreateWorkspaceInput {
  name: string;
  description?: string;
}

export interface UpdateWorkspaceInput {
  name?: string;
  description?: string;
}

export class WorkspaceService {
  /**
   * Get all workspaces owned by a user
   */
  async getUserWorkspaces(userId: string) {
    // FIXED: Get workspaces from workspace_members instead of ownerId
    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        description: workspaces.description,
        ownerId: workspaces.ownerId,
        createdAt: workspaces.createdAt,
        updatedAt: workspaces.updatedAt,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId))
      .orderBy(desc(workspaces.createdAt));

    const workspacesWithStats = await Promise.all(
      userWorkspaces.map(async (ws) => {
        const [memberCount] = await db
          .select({ count: count() })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, ws.id));

        return {
          ...ws,
          memberCount: memberCount?.count || 0,
          taskCount: 0,
          isActive: true,
        };
      }),
    );

    return workspacesWithStats;
  }

  /**
   * Get a single workspace by ID
   */
  async getWorkspaceById(workspaceId: string) {
    const [workspace] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!workspace) {
      throw new Error("Workspace not found");
    }

    return workspace;
  }

  /**
   * Create a new workspace for an existing user (owner)
   */
  async createWorkspace(
    _input: CreateWorkspaceInput,
    _ownerId: string,
    _ipAddress?: string,
  ): Promise<never> {
    throw new AppError(
      "Workspace creation is disabled. Origin CRM uses a single agency workspace.",
      403,
      "WORKSPACE_CREATION_DISABLED",
    );
  }

  /**
   * Update workspace details
   */
  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceInput,
    userId: string,
    ipAddress?: string,
  ) {
    const [workspace] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!workspace) {
      throw new Error("Workspace not found");
    }

    // Only owner can update
    if (workspace.ownerId !== userId) {
      throw new Error("Only the workspace owner can update it");
    }

    const updateData: any = {};
    if (input.name) updateData.name = input.name;
    if (input.description !== undefined)
      updateData.description = input.description;

    await db
      .update(workspaces)
      .set(updateData)
      .where(eq(workspaces.id, workspaceId));

    await activityService.logActivity({
      userId: userId,
      workspaceId: workspaceId,
      action: "Update",
      actionTitle: `updated workspace settings`,
      entityType: "workspace",
      entityId: workspaceId,
      details: { changes: input },
      ipAddress: ipAddress,
    });

    return this.getWorkspaceById(workspaceId);
  }

  /**
   * Delete workspace (only owner can delete)
   */
  async deleteWorkspace(
    _workspaceId: string,
    _userId: string,
    _ipAddress?: string,
  ): Promise<never> {
    throw new AppError(
      "Workspace deletion is disabled. Origin CRM uses a single agency workspace.",
      403,
      "WORKSPACE_DELETION_DISABLED",
    );
  }
}
