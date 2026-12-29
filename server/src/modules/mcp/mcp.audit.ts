import { db } from "../../db/drizzle";
import { mcpAuditLogs } from "../../db/schema";

export type McpAuditActionType = "oauth" | "read" | "write";
export type McpAuditOutcome =
  | "ok"
  | "replayed"
  | "denied"
  | "ambiguous"
  | "rate_limited"
  | "error";

export interface McpAuditEntry {
  workspaceId?: string | null;
  userId?: string | null;
  clientIdHash?: string | null;
  aiAppName?: string | null;
  toolName: string;
  actionType: McpAuditActionType;
  entityType?: string | null;
  entityId?: string | null;
  outcome: McpAuditOutcome;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

/**
 * Best-effort audit logger for MCP OAuth and tool activity.
 * Never throws so auditing cannot break OAuth or read tool responses.
 */
export async function logMcpAudit(entry: McpAuditEntry): Promise<void> {
  try {
    await db.insert(mcpAuditLogs).values({
      workspaceId: entry.workspaceId ?? null,
      userId: entry.userId ?? null,
      clientIdHash: entry.clientIdHash ? entry.clientIdHash.slice(0, 64) : null,
      aiAppName: entry.aiAppName ? entry.aiAppName.slice(0, 120) : null,
      toolName: entry.toolName.slice(0, 100),
      actionType: entry.actionType,
      entityType: entry.entityType ? entry.entityType.slice(0, 50) : null,
      entityId: entry.entityId ? entry.entityId.slice(0, 36) : null,
      outcome: entry.outcome,
      details: entry.details ?? null,
      ipAddress: entry.ipAddress ? entry.ipAddress.slice(0, 45) : null,
    });
  } catch (err: any) {
    console.warn("[MCP_AUDIT_ERROR]", err?.message || err);
  }
}
