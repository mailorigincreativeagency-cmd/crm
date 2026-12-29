import { v4 as uuidv4 } from "uuid";
import { and, eq, lt } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { mcpIdempotencyKeys } from "../../db/schema";
import { sha256Hex } from "./mcp.security";

const LOCK_DURATION_MS = 30 * 1000; // 30s lock for active execution
const KEY_TTL_MS = 24 * 60 * 60 * 1000; // 24h retention for completed results
const AUTO_KEY_BUCKET_MS = 2 * 60 * 1000; // 2-minute bucket when client omits idempotencyKey

export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalizeJson(v)).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== "idempotencyKey" && obj[k] !== undefined)
    .sort();
  return (
    "{" +
    keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(",") +
    "}"
  );
}

export function deriveRequestKeyHash(
  explicitKey: string | undefined,
  canonicalArgs: Record<string, unknown>,
  nowMs: number = Date.now(),
): string {
  const trimmed = explicitKey?.trim();
  if (trimmed) {
    return sha256Hex(`explicit:${trimmed}`);
  }
  const bucket = Math.floor(nowMs / AUTO_KEY_BUCKET_MS);
  return sha256Hex(`auto:${bucket}:${canonicalizeJson(canonicalArgs)}`);
}

function isDuplicateKeyError(err: any): boolean {
  return (
    err?.code === "ER_DUP_ENTRY" ||
    err?.cause?.code === "ER_DUP_ENTRY" ||
    err?.errno === 1062 ||
    err?.cause?.errno === 1062
  );
}

export interface IdempotentExecutionOptions<T> {
  workspaceId: string;
  userId: string;
  toolName: string;
  explicitKey?: string;
  canonicalArgs: Record<string, unknown>;
  /**
   * True ONLY for naturally idempotent writes (e.g., update_task).
   * Non-idempotent creates (create_task, create_subtask, add_task_comment,
   * create_calendar_event, apply_leave) MUST set this false so stuck-request
   * recovery never re-runs the write if the first save might have succeeded.
   */
  safeToAutoRetryIfStuck: boolean;
  /**
   * Check whether a stuck IN_PROGRESS request actually persisted its entity
   * in the database before deciding how to recover. Returns `{ entityType,
   * entityId, data }` if found, otherwise `null`.
   */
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
}

export interface IdempotentExecutionResult<T> {
  data: T;
  entityType: string;
  entityId: string;
  deduplicated: boolean;
  recoveredExisting: boolean;
}

export class IdempotencyConflictError extends Error {
  constructor(
    public readonly outcome: "replayed" | "error",
    message: string,
  ) {
    super(message);
    this.name = "IdempotencyConflictError";
  }
}

export async function executeWithIdempotency<T>(
  opts: IdempotentExecutionOptions<T>,
): Promise<IdempotentExecutionResult<T>> {
  const now = new Date();
  const requestKeyHash = deriveRequestKeyHash(
    opts.explicitKey,
    opts.canonicalArgs,
    now.getTime(),
  );

  // Lazy cleanup of expired rows
  await db
    .delete(mcpIdempotencyKeys)
    .where(lt(mcpIdempotencyKeys.expiresAt, now))
    .catch(() => {});

  const lockedUntil = new Date(now.getTime() + LOCK_DURATION_MS);
  const expiresAt = new Date(now.getTime() + KEY_TTL_MS);
  let rowId = uuidv4();

  const runAndRecord = async (): Promise<IdempotentExecutionResult<T>> => {
    try {
      const outcome = await opts.execute();
      await db
        .update(mcpIdempotencyKeys)
        .set({
          status: "SUCCEEDED",
          responseJson: outcome.data as any,
          entityType: outcome.entityType.slice(0, 50),
          entityId: outcome.entityId.slice(0, 36),
          errorMessage: null,
        })
        .where(eq(mcpIdempotencyKeys.id, rowId));
      return {
        data: outcome.data,
        entityType: outcome.entityType,
        entityId: outcome.entityId,
        deduplicated: false,
        recoveredExisting: false,
      };
    } catch (err: any) {
      await db
        .update(mcpIdempotencyKeys)
        .set({
          status: "FAILED",
          errorMessage: String(err?.message || "Write failed").slice(0, 250),
        })
        .where(eq(mcpIdempotencyKeys.id, rowId))
        .catch(() => {});
      throw err;
    }
  };

  try {
    await db.insert(mcpIdempotencyKeys).values({
      id: rowId,
      workspaceId: opts.workspaceId,
      userId: opts.userId,
      toolName: opts.toolName,
      requestKeyHash,
      status: "IN_PROGRESS",
      lockedUntil,
      expiresAt,
    });
    return await runAndRecord();
  } catch (err: any) {
    if (!isDuplicateKeyError(err)) throw err;
  }

  // Existing row matched (unique key prevented concurrent duplicate!)
  const [existing] = await db
    .select()
    .from(mcpIdempotencyKeys)
    .where(
      and(
        eq(mcpIdempotencyKeys.workspaceId, opts.workspaceId),
        eq(mcpIdempotencyKeys.userId, opts.userId),
        eq(mcpIdempotencyKeys.toolName, opts.toolName),
        eq(mcpIdempotencyKeys.requestKeyHash, requestKeyHash),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new IdempotencyConflictError(
      "error",
      "A concurrent request conflicted. Please check existing records and retry.",
    );
  }

  // Already succeeded -> return cached result verbatim (zero duplicate!)
  if (existing.status === "SUCCEEDED") {
    return {
      data: existing.responseJson as T,
      entityType: existing.entityType || "",
      entityId: existing.entityId || "",
      deduplicated: true,
      recoveredExisting: false,
    };
  }

  // Previously failed cleanly -> atomically reclaim and retry
  if (existing.status === "FAILED") {
    rowId = existing.id;
    const [reclaim] = await db
      .update(mcpIdempotencyKeys)
      .set({
        status: "IN_PROGRESS",
        lockedUntil,
        expiresAt,
        errorMessage: null,
      })
      .where(
        and(
          eq(mcpIdempotencyKeys.id, existing.id),
          eq(mcpIdempotencyKeys.status, "FAILED"),
        ),
      );
    if ((reclaim as any)?.affectedRows === 1) {
      return await runAndRecord();
    }
    throw new IdempotencyConflictError(
      "replayed",
      "Another retry is currently running. Please wait before checking again.",
    );
  }

  // Still actively locked in progress
  if (
    existing.status === "IN_PROGRESS" &&
    existing.lockedUntil.getTime() > Date.now()
  ) {
    throw new IdempotencyConflictError(
      "replayed",
      "This exact request is already in progress. Please wait a moment and check with a read tool instead of retrying.",
    );
  }

  // ── STUCK REQUEST RECOVERY (IN_PROGRESS past lockedUntil, or STUCK_NEEDS_CHECK) ──
  // 1. FIRST check whether the original request actually saved the entity!
  if (opts.checkAlreadySaved) {
    const found = await opts.checkAlreadySaved(existing.createdAt);
    if (found) {
      await db
        .update(mcpIdempotencyKeys)
        .set({
          status: "SUCCEEDED",
          responseJson: found.data as any,
          entityType: found.entityType.slice(0, 50),
          entityId: found.entityId.slice(0, 36),
          errorMessage: null,
        })
        .where(eq(mcpIdempotencyKeys.id, existing.id));
      return {
        data: found.data,
        entityType: found.entityType,
        entityId: found.entityId,
        deduplicated: true,
        recoveredExisting: true,
      };
    }
  }

  // 2. If safe to auto-retry (only idempotent update_task), atomically reclaim & execute
  if (opts.safeToAutoRetryIfStuck) {
    rowId = existing.id;
    const [reclaim] = await db
      .update(mcpIdempotencyKeys)
      .set({
        status: "IN_PROGRESS",
        lockedUntil,
        expiresAt,
        errorMessage: null,
      })
      .where(
        and(
          eq(mcpIdempotencyKeys.id, existing.id),
          eq(mcpIdempotencyKeys.status, "IN_PROGRESS"),
          lt(mcpIdempotencyKeys.lockedUntil, new Date()),
        ),
      );
    if ((reclaim as any)?.affectedRows === 1) {
      return await runAndRecord();
    }
  }

  // 3. For non-idempotent creates where original save outcome is uncertain and
  //    nothing matched DB lookup: NEVER blindly re-run (prevents silent duplicates!).
  await db
    .update(mcpIdempotencyKeys)
    .set({
      status: "STUCK_NEEDS_CHECK",
      errorMessage:
        "Previous attempt timed out before finishing; verify with read tool before creating again.",
    })
    .where(eq(mcpIdempotencyKeys.id, existing.id));

  throw new IdempotencyConflictError(
    "error",
    "A previous identical request timed out before finishing. To avoid creating a duplicate, please check Origin CRM with a read tool first (or supply a new idempotencyKey only after confirming it was not created).",
  );
}
