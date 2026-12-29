import { eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { mcpSettings } from "../../db/schema";
import {
  isMcpGloballyEnabled,
  isMcpWritesGloballyEnabled,
} from "./mcp.security";
import { logMcpAudit } from "./mcp.audit";

export interface McpWorkspaceSettingsDTO {
  workspaceId: string;
  globalEnabled: boolean;
  globalWritesEnabled: boolean;
  mcpEnabled: boolean;
  allowTaskComments: boolean;
  writesEnabled: boolean;
  effectiveEnabled: boolean;
  effectiveWritesEnabled: boolean;
  updatedById: string | null;
  updatedAt: string | null;
}

export class McpSettingsService {
  async getSettings(workspaceId: string): Promise<McpWorkspaceSettingsDTO> {
    const globalEnabled = isMcpGloballyEnabled();
    const globalWritesEnabled = isMcpWritesGloballyEnabled();
    const [row] = await db
      .select({
        workspaceId: mcpSettings.workspaceId,
        mcpEnabled: mcpSettings.mcpEnabled,
        allowTaskComments: mcpSettings.allowTaskComments,
        writesEnabled: mcpSettings.writesEnabled,
        updatedById: mcpSettings.updatedById,
        updatedAt: mcpSettings.updatedAt,
      })
      .from(mcpSettings)
      .where(eq(mcpSettings.workspaceId, workspaceId))
      .limit(1);

    const mcpEnabled = Boolean(row?.mcpEnabled);
    const allowTaskComments = Boolean(row?.allowTaskComments);
    const writesEnabled = Boolean(row?.writesEnabled);

    return {
      workspaceId,
      globalEnabled,
      globalWritesEnabled,
      mcpEnabled,
      allowTaskComments,
      writesEnabled,
      effectiveEnabled: globalEnabled && mcpEnabled,
      effectiveWritesEnabled:
        globalEnabled && globalWritesEnabled && mcpEnabled && writesEnabled,
      updatedById: row?.updatedById ?? null,
      updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    };
  }

  async isWorkspaceMcpEnabled(workspaceId: string): Promise<boolean> {
    if (!isMcpGloballyEnabled()) return false;
    const [row] = await db
      .select({ mcpEnabled: mcpSettings.mcpEnabled })
      .from(mcpSettings)
      .where(eq(mcpSettings.workspaceId, workspaceId))
      .limit(1);
    return Boolean(row?.mcpEnabled);
  }

  async isWorkspaceWritesEnabled(workspaceId: string): Promise<boolean> {
    if (!isMcpWritesGloballyEnabled()) return false;
    const [row] = await db
      .select({
        mcpEnabled: mcpSettings.mcpEnabled,
        writesEnabled: mcpSettings.writesEnabled,
      })
      .from(mcpSettings)
      .where(eq(mcpSettings.workspaceId, workspaceId))
      .limit(1);
    return Boolean(row?.mcpEnabled) && Boolean(row?.writesEnabled);
  }

  async areTaskCommentsAllowed(workspaceId: string): Promise<boolean> {
    const [row] = await db
      .select({ allowTaskComments: mcpSettings.allowTaskComments })
      .from(mcpSettings)
      .where(eq(mcpSettings.workspaceId, workspaceId))
      .limit(1);
    return Boolean(row?.allowTaskComments);
  }

  async updateSettings(
    workspaceId: string,
    actorUserId: string,
    patch: {
      mcpEnabled?: boolean;
      allowTaskComments?: boolean;
      writesEnabled?: boolean;
    },
    ipAddress?: string,
  ): Promise<McpWorkspaceSettingsDTO> {
    const current = await this.getSettings(workspaceId);
    const nextEnabled =
      typeof patch.mcpEnabled === "boolean"
        ? patch.mcpEnabled
        : current.mcpEnabled;
    const nextComments =
      typeof patch.allowTaskComments === "boolean"
        ? patch.allowTaskComments
        : current.allowTaskComments;
    const nextWrites =
      typeof patch.writesEnabled === "boolean"
        ? patch.writesEnabled
        : current.writesEnabled;

    const [existing] = await db
      .select({ workspaceId: mcpSettings.workspaceId })
      .from(mcpSettings)
      .where(eq(mcpSettings.workspaceId, workspaceId))
      .limit(1);

    if (existing) {
      await db
        .update(mcpSettings)
        .set({
          mcpEnabled: nextEnabled,
          allowTaskComments: nextComments,
          writesEnabled: nextWrites,
          updatedById: actorUserId,
        })
        .where(eq(mcpSettings.workspaceId, workspaceId));
    } else {
      await db.insert(mcpSettings).values({
        workspaceId,
        mcpEnabled: nextEnabled,
        allowTaskComments: nextComments,
        writesEnabled: nextWrites,
        updatedById: actorUserId,
      });
    }

    await logMcpAudit({
      workspaceId,
      userId: actorUserId,
      toolName: "mcp.settings.update",
      actionType: "oauth",
      outcome: "ok",
      details: {
        mcpEnabled: nextEnabled,
        allowTaskComments: nextComments,
        writesEnabled: nextWrites,
      },
      ipAddress: ipAddress || null,
    });

    return this.getSettings(workspaceId);
  }
}

export const mcpSettingsService = new McpSettingsService();
