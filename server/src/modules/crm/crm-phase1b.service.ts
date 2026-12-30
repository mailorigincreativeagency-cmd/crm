import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  activityLogs,
  contacts,
  crmActivities,
  crmAssignmentLogs,
  crmAssignmentRules,
  crmConsentLogs,
  crmCustomFields,
  crmErasureLogs,
  crmImportLogs,
  crmImportSessions,
  crmLeadStages,
  leads,
  taskComments,
  tasks,
  users,
  workspaceMembers,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import type { CrmActor } from "./crm.service";

export const DEFAULT_LEAD_STAGES = [
  { slug: "NEW", label: "Untouched", color: "#3b82f6", isDefault: true, isConverted: false },
  { slug: "CONTACTED", label: "Contacted", color: "#f59e0b", isDefault: false, isConverted: false },
  { slug: "QUALIFIED", label: "Qualified", color: "#10b981", isDefault: false, isConverted: false },
  { slug: "UNQUALIFIED", label: "Unqualified", color: "#64748b", isDefault: false, isConverted: false },
  { slug: "CONVERTED", label: "Converted", color: "#8b5cf6", isDefault: false, isConverted: true },
];

export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "DROPDOWN";

export interface LeadStageRow {
  id: string;
  workspaceId: string;
  slug: string;
  label: string;
  color: string | null;
  position: number;
  isDefault: boolean;
  isConverted: boolean;
  isActive: boolean;
}

export interface CustomFieldRow {
  id: string;
  workspaceId: string;
  entityType: "LEAD";
  fieldKey: string;
  label: string;
  fieldType: CustomFieldType;
  options: string[];
  isRequired: boolean;
  isActive: boolean;
  position: number;
}

function parseJsonStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === "string") {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function slugifyKey(raw: string, upper = false): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  if (!cleaned) return "";
  return upper ? cleaned.toUpperCase() : cleaned.toLowerCase();
}

export function validateCustomFieldValues(
  fields: CustomFieldRow[],
  rawInput: Record<string, unknown> | null | undefined,
  options?: { enforceRequired?: boolean },
): { values: Record<string, string | number | null>; errors: string[] } {
  const input = rawInput && typeof rawInput === "object" ? rawInput : {};
  const values: Record<string, string | number | null> = {};
  const errors: string[] = [];

  for (const field of fields) {
    if (!field.isActive) continue;
    const raw = input[field.fieldKey];
    const isBlank =
      raw === undefined || raw === null || String(raw).trim() === "";

    if (isBlank) {
      if (options?.enforceRequired && field.isRequired) {
        errors.push(`${field.label} is required`);
      }
      continue;
    }

    const str = String(raw).trim();
    if (field.fieldType === "TEXT") {
      values[field.fieldKey] = str.slice(0, 500);
    } else if (field.fieldType === "NUMBER") {
      const n = Number(str.replace(/,/g, ""));
      if (!Number.isFinite(n)) {
        errors.push(`${field.label} must be a valid number`);
      } else {
        values[field.fieldKey] = n;
      }
    } else if (field.fieldType === "DATE") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        errors.push(`${field.label} must be a date (YYYY-MM-DD)`);
      } else {
        values[field.fieldKey] = str;
      }
    } else if (field.fieldType === "DROPDOWN") {
      const match = field.options.find(
        (opt) => opt.toLowerCase() === str.toLowerCase(),
      );
      if (!match) {
        errors.push(
          `${field.label} must be one of: ${field.options.join(", ")}`,
        );
      } else {
        values[field.fieldKey] = match;
      }
    }
  }

  return { values, errors };
}

export class CrmPhase1BService {
  // ==================== CUSTOM LEAD STAGES ====================
  async ensureDefaultLeadStages(workspaceId: string) {
    const [{ cnt }] = await db
      .select({ cnt: count() })
      .from(crmLeadStages)
      .where(eq(crmLeadStages.workspaceId, workspaceId));
    if (Number(cnt ?? 0) > 0) return;

    await db
      .insert(crmLeadStages)
      .ignore()
      .values(
        DEFAULT_LEAD_STAGES.map((s, idx) => ({
          id: uuidv4(),
          workspaceId,
          slug: s.slug,
          label: s.label,
          color: s.color,
          position: idx,
          isDefault: s.isDefault,
          isConverted: s.isConverted,
          isActive: true,
        })),
      );
  }

  async listLeadStages(workspaceId: string): Promise<LeadStageRow[]> {
    await this.ensureDefaultLeadStages(workspaceId);
    const rows = await db
      .select()
      .from(crmLeadStages)
      .where(eq(crmLeadStages.workspaceId, workspaceId))
      .orderBy(asc(crmLeadStages.position), asc(crmLeadStages.createdAt));
    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      slug: r.slug,
      label: r.label,
      color: r.color,
      position: r.position,
      isDefault: Boolean(r.isDefault),
      isConverted: Boolean(r.isConverted),
      isActive: Boolean(r.isActive),
    }));
  }

  async createLeadStage(
    workspaceId: string,
    data: { label: string; slug?: string; color?: string | null },
  ) {
    await this.ensureDefaultLeadStages(workspaceId);
    const slug = slugifyKey(data.slug || data.label, true);
    if (!slug) {
      throw new AppError("Valid stage label is required.", 400, "VALIDATION_ERROR");
    }
    const [{ maxPos }] = await db
      .select({
        maxPos: sql<number>`COALESCE(MAX(${crmLeadStages.position}), -1)`,
      })
      .from(crmLeadStages)
      .where(eq(crmLeadStages.workspaceId, workspaceId));

    const id = uuidv4();
    try {
      await db.insert(crmLeadStages).values({
        id,
        workspaceId,
        slug,
        label: data.label.trim().slice(0, 100),
        color: data.color || "#64748b",
        position: Number(maxPos ?? -1) + 1,
        isDefault: false,
        isConverted: false,
        isActive: true,
      });
    } catch (err: any) {
      if ((err?.code || err?.cause?.code) === "ER_DUP_ENTRY") {
        throw new AppError(
          "A lead stage with that key already exists.",
          409,
          "STAGE_DUPLICATE",
        );
      }
      throw err;
    }
    const [created] = await db
      .select()
      .from(crmLeadStages)
      .where(eq(crmLeadStages.id, id))
      .limit(1);
    return created;
  }

  async updateLeadStage(
    workspaceId: string,
    id: string,
    data: { label?: string; color?: string | null; isActive?: boolean },
  ) {
    const [existing] = await db
      .select()
      .from(crmLeadStages)
      .where(
        and(eq(crmLeadStages.workspaceId, workspaceId), eq(crmLeadStages.id, id)),
      )
      .limit(1);
    if (!existing) {
      throw new AppError("Lead stage not found.", 404, "STAGE_NOT_FOUND");
    }
    const patch: Record<string, any> = {};
    if (data.label !== undefined) patch.label = data.label.trim().slice(0, 100);
    if (data.color !== undefined) patch.color = data.color;
    if (data.isActive !== undefined) {
      if (
        !data.isActive &&
        (existing.isDefault ||
          existing.isConverted ||
          existing.slug === "NEW" ||
          existing.slug === "CONVERTED")
      ) {
        throw new AppError(
          "NEW and CONVERTED stages cannot be disabled.",
          400,
          "STAGE_PROTECTED",
        );
      }
      patch.isActive = data.isActive;
    }
    await db
      .update(crmLeadStages)
      .set(patch)
      .where(
        and(eq(crmLeadStages.workspaceId, workspaceId), eq(crmLeadStages.id, id)),
      );
    const [updated] = await db
      .select()
      .from(crmLeadStages)
      .where(eq(crmLeadStages.id, id))
      .limit(1);
    return updated;
  }

  async reorderLeadStages(workspaceId: string, stageIds: string[]) {
    const existing = await this.listLeadStages(workspaceId);
    const valid = new Set(existing.map((s) => s.id));
    for (const sid of stageIds) {
      if (!valid.has(sid)) {
        throw new AppError("Lead stage not found.", 404, "STAGE_NOT_FOUND");
      }
    }
    await db.transaction(async (tx) => {
      for (let i = 0; i < stageIds.length; i++) {
        await tx
          .update(crmLeadStages)
          .set({ position: i })
          .where(
            and(
              eq(crmLeadStages.workspaceId, workspaceId),
              eq(crmLeadStages.id, stageIds[i]),
            ),
          );
      }
    });
    return this.listLeadStages(workspaceId);
  }

  async deleteLeadStage(
    workspaceId: string,
    id: string,
    moveToStageSlug?: string | null,
  ) {
    const [stage] = await db
      .select()
      .from(crmLeadStages)
      .where(
        and(eq(crmLeadStages.workspaceId, workspaceId), eq(crmLeadStages.id, id)),
      )
      .limit(1);
    if (!stage) {
      throw new AppError("Lead stage not found.", 404, "STAGE_NOT_FOUND");
    }
    if (
      stage.isDefault ||
      stage.isConverted ||
      stage.slug === "NEW" ||
      stage.slug === "CONVERTED"
    ) {
      throw new AppError(
        "NEW and CONVERTED stages cannot be deleted.",
        400,
        "STAGE_PROTECTED",
      );
    }

    const [{ leadCount }] = await db
      .select({ leadCount: count() })
      .from(leads)
      .where(
        and(eq(leads.workspaceId, workspaceId), eq(leads.status, stage.slug)),
      );
    const cnt = Number(leadCount ?? 0);

    if (cnt > 0) {
      if (!moveToStageSlug || moveToStageSlug === stage.slug) {
        throw new AppError(
          `Cannot delete "${stage.label}" while ${cnt} lead(s) use it. Choose a fallback stage to move them first, or disable this stage instead.`,
          409,
          "STAGE_HAS_LEADS",
          { leadCount: cnt },
        );
      }
      const [target] = await db
        .select()
        .from(crmLeadStages)
        .where(
          and(
            eq(crmLeadStages.workspaceId, workspaceId),
            eq(crmLeadStages.slug, moveToStageSlug),
          ),
        )
        .limit(1);
      if (!target) {
        throw new AppError("Fallback stage not found.", 400, "INVALID_FALLBACK_STAGE");
      }
      await db.transaction(async (tx) => {
        await tx
          .update(leads)
          .set({ status: target.slug })
          .where(
            and(eq(leads.workspaceId, workspaceId), eq(leads.status, stage.slug)),
          );
        await tx
          .delete(crmLeadStages)
          .where(
            and(eq(crmLeadStages.workspaceId, workspaceId), eq(crmLeadStages.id, id)),
          );
      });
      return { movedLeads: cnt, movedTo: target.slug };
    }

    await db
      .delete(crmLeadStages)
      .where(
        and(eq(crmLeadStages.workspaceId, workspaceId), eq(crmLeadStages.id, id)),
      );
    return { movedLeads: 0, movedTo: null };
  }

  // ==================== CUSTOM FIELDS (LEADS) ====================
  async listCustomFields(workspaceId: string): Promise<CustomFieldRow[]> {
    const rows = await db
      .select()
      .from(crmCustomFields)
      .where(
        and(
          eq(crmCustomFields.workspaceId, workspaceId),
          eq(crmCustomFields.entityType, "LEAD"),
        ),
      )
      .orderBy(asc(crmCustomFields.position), asc(crmCustomFields.createdAt));

    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      entityType: "LEAD",
      fieldKey: r.fieldKey,
      label: r.label,
      fieldType: r.fieldType as CustomFieldType,
      options: parseJsonStringArray(r.optionsJson),
      isRequired: Boolean(r.isRequired),
      isActive: Boolean(r.isActive),
      position: r.position,
    }));
  }

  async createCustomField(
    workspaceId: string,
    data: {
      label: string;
      fieldKey?: string;
      fieldType: CustomFieldType;
      options?: string[];
      isRequired?: boolean;
    },
  ) {
    const fieldKey = slugifyKey(data.fieldKey || data.label, false);
    if (!fieldKey) {
      throw new AppError("Valid field label is required.", 400, "VALIDATION_ERROR");
    }
    const cleanOptions =
      data.fieldType === "DROPDOWN"
        ? Array.from(
            new Set((data.options ?? []).map((o) => o.trim()).filter(Boolean)),
          )
        : [];
    if (data.fieldType === "DROPDOWN" && cleanOptions.length === 0) {
      throw new AppError(
        "Dropdown fields require at least one option.",
        400,
        "VALIDATION_ERROR",
      );
    }

    const [{ maxPos }] = await db
      .select({
        maxPos: sql<number>`COALESCE(MAX(${crmCustomFields.position}), -1)`,
      })
      .from(crmCustomFields)
      .where(eq(crmCustomFields.workspaceId, workspaceId));

    const id = uuidv4();
    try {
      await db.insert(crmCustomFields).values({
        id,
        workspaceId,
        entityType: "LEAD",
        fieldKey,
        label: data.label.trim().slice(0, 120),
        fieldType: data.fieldType,
        optionsJson: cleanOptions.length > 0 ? cleanOptions : null,
        isRequired: Boolean(data.isRequired),
        isActive: true,
        position: Number(maxPos ?? -1) + 1,
      });
    } catch (err: any) {
      if ((err?.code || err?.cause?.code) === "ER_DUP_ENTRY") {
        throw new AppError(
          `Custom field "${fieldKey}" already exists.`,
          409,
          "FIELD_DUPLICATE",
        );
      }
      throw err;
    }

    const list = await this.listCustomFields(workspaceId);
    return list.find((f) => f.id === id)!;
  }

  async updateCustomField(
    workspaceId: string,
    id: string,
    data: {
      label?: string;
      options?: string[];
      isRequired?: boolean;
      isActive?: boolean;
    },
  ) {
    const [existing] = await db
      .select()
      .from(crmCustomFields)
      .where(
        and(
          eq(crmCustomFields.workspaceId, workspaceId),
          eq(crmCustomFields.id, id),
        ),
      )
      .limit(1);
    if (!existing) {
      throw new AppError("Custom field not found.", 404, "FIELD_NOT_FOUND");
    }
    const patch: Record<string, any> = {};
    if (data.label !== undefined) patch.label = data.label.trim().slice(0, 120);
    if (data.isRequired !== undefined) patch.isRequired = data.isRequired;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.options !== undefined && existing.fieldType === "DROPDOWN") {
      const clean = Array.from(
        new Set(data.options.map((o) => o.trim()).filter(Boolean)),
      );
      if (clean.length === 0) {
        throw new AppError(
          "Dropdown fields require at least one option.",
          400,
          "VALIDATION_ERROR",
        );
      }
      patch.optionsJson = clean;
    }

    await db
      .update(crmCustomFields)
      .set(patch)
      .where(
        and(
          eq(crmCustomFields.workspaceId, workspaceId),
          eq(crmCustomFields.id, id),
        ),
      );
    const list = await this.listCustomFields(workspaceId);
    return list.find((f) => f.id === id)!;
  }

  async deleteCustomField(workspaceId: string, id: string) {
    await db
      .delete(crmCustomFields)
      .where(
        and(
          eq(crmCustomFields.workspaceId, workspaceId),
          eq(crmCustomFields.id, id),
        ),
      );
  }

  // ==================== ROUND-ROBIN ASSIGNMENT RULES ====================
  async listAssignmentRules(workspaceId: string) {
    const rows = await db
      .select()
      .from(crmAssignmentRules)
      .where(eq(crmAssignmentRules.workspaceId, workspaceId))
      .orderBy(asc(crmAssignmentRules.priority), asc(crmAssignmentRules.createdAt));

    return rows.map((r) => ({
      ...r,
      assigneeIds: parseJsonStringArray(r.assigneeIdsJson),
    }));
  }

  async createAssignmentRule(
    actor: CrmActor,
    data: {
      name: string;
      matchSource?: string | null;
      matchService?: string | null;
      matchCity?: string | null;
      assigneeIds: string[];
      priority?: number;
      fallbackUnassigned?: boolean;
      isActive?: boolean;
    },
  ) {
    const id = uuidv4();
    const assigneeIds = Array.from(new Set(data.assigneeIds.filter(Boolean)));
    if (assigneeIds.length > 0) {
      const mems = await db
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, actor.workspaceId),
            inArray(workspaceMembers.userId, assigneeIds),
          ),
        );
      if (mems.length !== assigneeIds.length) {
        throw new AppError(
          "One or more assignees do not belong to this workspace.",
          400,
          "INVALID_ASSIGNEE",
        );
      }
    }

    await db.insert(crmAssignmentRules).values({
      id,
      workspaceId: actor.workspaceId,
      name: data.name.trim().slice(0, 150),
      matchSource: data.matchSource?.trim().toUpperCase() || null,
      matchService: data.matchService?.trim() || null,
      matchCity: data.matchCity?.trim() || null,
      assigneeIdsJson: assigneeIds,
      cursorIndex: 0,
      priority: data.priority ?? 0,
      fallbackUnassigned:
        data.fallbackUnassigned !== undefined ? data.fallbackUnassigned : true,
      isActive: data.isActive !== undefined ? data.isActive : true,
      createdById: actor.id,
    });

    const rules = await this.listAssignmentRules(actor.workspaceId);
    return rules.find((r) => r.id === id)!;
  }

  async updateAssignmentRule(
    actor: CrmActor,
    id: string,
    data: Partial<{
      name: string;
      matchSource: string | null;
      matchService: string | null;
      matchCity: string | null;
      assigneeIds: string[];
      priority: number;
      fallbackUnassigned: boolean;
      isActive: boolean;
    }>,
  ) {
    const [existing] = await db
      .select()
      .from(crmAssignmentRules)
      .where(
        and(
          eq(crmAssignmentRules.workspaceId, actor.workspaceId),
          eq(crmAssignmentRules.id, id),
        ),
      )
      .limit(1);
    if (!existing) {
      throw new AppError("Assignment rule not found.", 404, "RULE_NOT_FOUND");
    }

    const patch: Record<string, any> = {};
    if (data.name !== undefined) patch.name = data.name.trim().slice(0, 150);
    if (data.matchSource !== undefined) {
      patch.matchSource = data.matchSource?.trim().toUpperCase() || null;
    }
    if (data.matchService !== undefined) {
      patch.matchService = data.matchService?.trim() || null;
    }
    if (data.matchCity !== undefined) {
      patch.matchCity = data.matchCity?.trim() || null;
    }
    if (data.assigneeIds !== undefined) {
      patch.assigneeIdsJson = Array.from(
        new Set(data.assigneeIds.filter(Boolean)),
      );
    }
    if (data.priority !== undefined) patch.priority = data.priority;
    if (data.fallbackUnassigned !== undefined) {
      patch.fallbackUnassigned = data.fallbackUnassigned;
    }
    if (data.isActive !== undefined) patch.isActive = data.isActive;

    await db
      .update(crmAssignmentRules)
      .set(patch)
      .where(
        and(
          eq(crmAssignmentRules.workspaceId, actor.workspaceId),
          eq(crmAssignmentRules.id, id),
        ),
      );
    const rules = await this.listAssignmentRules(actor.workspaceId);
    return rules.find((r) => r.id === id)!;
  }

  async deleteAssignmentRule(workspaceId: string, id: string) {
    await db
      .delete(crmAssignmentRules)
      .where(
        and(
          eq(crmAssignmentRules.workspaceId, workspaceId),
          eq(crmAssignmentRules.id, id),
        ),
      );
  }

  async listAssignmentLogs(workspaceId: string) {
    return db
      .select()
      .from(crmAssignmentLogs)
      .where(eq(crmAssignmentLogs.workspaceId, workspaceId))
      .orderBy(desc(crmAssignmentLogs.createdAt))
      .limit(100);
  }

  /**
   * Resolve round-robin owner for a new lead (single or imported batch).
   * Skips inactive / non-internal / non-member users. Falls back to null (unassigned)
   * if a rule matches but has zero active eligible assignees.
   */
  async pickAssigneeByRules(
    workspaceId: string,
    criteria: { source?: string | null; service?: string | null; city?: string | null },
    preloaded?: {
      rules: Array<Awaited<ReturnType<CrmPhase1BService["listAssignmentRules"]>>[number]>;
      activeUserIds: Set<string>;
    },
  ): Promise<{
    matched: boolean;
    ruleId: string | null;
    ruleName: string | null;
    assignedToId: string | null;
    reason: string;
  }> {
    const rules = (
      preloaded?.rules ?? (await this.listAssignmentRules(workspaceId))
    ).filter((r) => r.isActive);

    const src = (criteria.source || "").trim().toUpperCase();
    const svc = (criteria.service || "").trim().toLowerCase();
    const city = (criteria.city || "").trim().toLowerCase();

    const matchedRule = rules.find((rule) => {
      if (rule.matchSource && rule.matchSource.toUpperCase() !== src) return false;
      if (rule.matchService && rule.matchService.toLowerCase() !== svc) return false;
      if (rule.matchCity && rule.matchCity.toLowerCase() !== city) return false;
      return true;
    });

    if (!matchedRule) {
      return {
        matched: false,
        ruleId: null,
        ruleName: null,
        assignedToId: null,
        reason: "No assignment rule matched",
      };
    }

    let activeIds: Set<string>;
    if (preloaded) {
      activeIds = preloaded.activeUserIds;
    } else {
      const mems = await db
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.userType, "INTERNAL"),
            eq(users.isActive, "Active"),
          ),
        );
      activeIds = new Set(mems.map((m) => m.userId));
    }

    const candidates = matchedRule.assigneeIds;
    let picked: string | null = null;
    let nextCursor = matchedRule.cursorIndex;

    if (candidates.length > 0) {
      const start = matchedRule.cursorIndex % candidates.length;
      for (let offset = 0; offset < candidates.length; offset++) {
        const idx = (start + offset) % candidates.length;
        const candidateId = candidates[idx];
        if (activeIds.has(candidateId)) {
          picked = candidateId;
          nextCursor = (idx + 1) % candidates.length;
          break;
        }
      }
    }

    // Update cursor in memory (for batched imports) AND DB
    matchedRule.cursorIndex = nextCursor;
    await db
      .update(crmAssignmentRules)
      .set({ cursorIndex: nextCursor })
      .where(
        and(
          eq(crmAssignmentRules.workspaceId, workspaceId),
          eq(crmAssignmentRules.id, matchedRule.id),
        ),
      );

    if (!picked) {
      return {
        matched: true,
        ruleId: matchedRule.id,
        ruleName: matchedRule.name,
        assignedToId: null,
        reason: `Rule "${matchedRule.name}" matched, no active user — left unassigned`,
      };
    }

    return {
      matched: true,
      ruleId: matchedRule.id,
      ruleName: matchedRule.name,
      assignedToId: picked,
      reason: `Assigned by round-robin rule "${matchedRule.name}"`,
    };
  }

  async logAssignment(
    workspaceId: string,
    leadId: string,
    ruleId: string | null,
    assignedToId: string | null,
    reason: string,
  ) {
    await db.insert(crmAssignmentLogs).values({
      id: uuidv4(),
      workspaceId,
      leadId,
      ruleId,
      assignedToId,
      reason: reason.slice(0, 255),
    });
  }

  async getActiveInternalUserIds(workspaceId: string): Promise<Set<string>> {
    const mems = await db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.userType, "INTERNAL"),
          eq(users.isActive, "Active"),
        ),
      );
    return new Set(mems.map((m) => m.userId));
  }

  // ==================== ERASE / ANONYMIZE PERSON (ADMIN ONLY) ====================
  async erasePerson(
    actor: CrmActor,
    data: {
      entityType: "LEAD" | "CONTACT";
      entityId: string;
      confirm: boolean;
      reason?: string | null;
    },
  ) {
    if (!data.confirm) {
      throw new AppError(
        "Explicit confirmation is required to erase a person.",
        400,
        "CONFIRMATION_REQUIRED",
      );
    }

    const refHash = crypto
      .createHash("sha256")
      .update(`${actor.workspaceId}:${data.entityType}:${data.entityId}`)
      .digest("hex");

    const summary = await db.transaction(async (tx) => {
      // Collect PII needles in memory only (NEVER logged or stored!)
      const piiNeedles: string[] = [];
      let foundName = "";

      if (data.entityType === "LEAD") {
        const [row] = await tx
          .select()
          .from(leads)
          .where(
            and(
              eq(leads.workspaceId, actor.workspaceId),
              eq(leads.id, data.entityId),
            ),
          )
          .limit(1);
        if (!row) throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
        foundName = row.fullName;
        for (const v of [
          row.fullName,
          row.email,
          row.emailNorm,
          row.phone,
          row.phoneDigits,
          row.altPhone,
          row.altPhoneDigits,
          row.guardianName,
          row.guardianPhone,
          row.guardianPhoneDigits,
          row.guardianEmail,
          row.guardianEmailNorm,
        ]) {
          if (v && v !== "Erased Person" && v.trim().length >= 3) {
            piiNeedles.push(v.trim().toLowerCase());
          }
        }

        await tx
          .update(leads)
          .set({
            fullName: "Erased Person",
            companyName: null,
            email: null,
            emailNorm: null,
            phone: null,
            phoneDigits: null,
            altPhone: null,
            altPhoneDigits: null,
            city: null,
            state: null,
            dob: null,
            guardianName: null,
            guardianRelation: null,
            guardianPhone: null,
            guardianPhoneDigits: null,
            guardianEmail: null,
            guardianEmailNorm: null,
            guardianConsentStatus: "WITHDRAWN",
            currentStatus: null,
            schoolCollege: null,
            age: null,
            medium: null,
            campaign: null,
            lastQualification: null,
            boardUniversity: null,
            passingYear: null,
            marksPercent: null,
            service: null,
            courseLevel: null,
            intakeYear: null,
            preferredCollege: null,
            preferredCity: null,
            budget: null,
            designation: null,
            industry: null,
            companySize: null,
            requirement: null,
            expectedValue: null,
            expectedCloseDate: null,
            clientAccount: null,
            preferredLanguage: null,
            callOutcome: null,
            callbackAt: null,
            callAttempts: 0,
            nextFollowUpAt: null,
            notes: null,
            customFieldsJson: null,
            consentStatus: "WITHDRAWN",
            dndCall: true,
            dndWhatsapp: true,
            dndEmail: true,
            consentSource: "erased",
            consentUpdatedAt: new Date(),
          })
          .where(
            and(
              eq(leads.workspaceId, actor.workspaceId),
              eq(leads.id, data.entityId),
            ),
          );
      } else {
        const [row] = await tx
          .select()
          .from(contacts)
          .where(
            and(
              eq(contacts.workspaceId, actor.workspaceId),
              eq(contacts.id, data.entityId),
            ),
          )
          .limit(1);
        if (!row) {
          throw new AppError("Contact not found.", 404, "CONTACT_NOT_FOUND");
        }
        foundName = [row.firstName, row.lastName].filter(Boolean).join(" ");
        for (const v of [foundName, row.firstName, row.lastName, row.email, row.emailNorm, row.phone, row.phoneDigits]) {
          if (v && v !== "Erased Person" && v.trim().length >= 3) {
            piiNeedles.push(v.trim().toLowerCase());
          }
        }

        await tx
          .update(contacts)
          .set({
            firstName: "Erased Person",
            lastName: null,
            email: null,
            emailNorm: null,
            phone: null,
            phoneDigits: null,
            city: null,
            state: null,
            relation: null,
            jobTitle: null,
            consentStatus: "WITHDRAWN",
            dndCall: true,
            dndWhatsapp: true,
            dndEmail: true,
            consentSource: "erased",
            consentUpdatedAt: new Date(),
          })
          .where(
            and(
              eq(contacts.workspaceId, actor.workspaceId),
              eq(contacts.id, data.entityId),
            ),
          );
      }

      // 1. Delete notes timeline
      const [delAct]: any = await tx
        .delete(crmActivities)
        .where(
          and(
            eq(crmActivities.workspaceId, actor.workspaceId),
            eq(crmActivities.entityType, data.entityType),
            eq(crmActivities.entityId, data.entityId),
          ),
        );

      // 2. Scrub consent logs (keep legal status, remove proof notes & IP)
      const [scrubConsent]: any = await tx
        .update(crmConsentLogs)
        .set({ proofNote: null, ipAddress: null })
        .where(
          and(
            eq(crmConsentLogs.workspaceId, actor.workspaceId),
            eq(crmConsentLogs.entityType, data.entityType),
            eq(crmConsentLogs.entityId, data.entityId),
          ),
        );

      // 3. Anonymize linked follow-up tasks + delete their comments
      const linkedTasks = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.workspaceId, actor.workspaceId),
            eq(tasks.crmEntityType, data.entityType),
            eq(tasks.crmEntityId, data.entityId),
          ),
        );
      let scrubbedTasks = 0;
      if (linkedTasks.length > 0) {
        const tIds = linkedTasks.map((t) => t.id);
        await tx.delete(taskComments).where(inArray(taskComments.taskId, tIds));
        await tx
          .update(tasks)
          .set({ title: "Follow-up (erased)", description: null })
          .where(
            and(
              eq(tasks.workspaceId, actor.workspaceId),
              inArray(tasks.id, tIds),
            ),
          );
        scrubbedTasks = tIds.length;
      }

      // 4. Scrub activity_logs referencing entityId or containing PII needles
      const wsLogs = await tx
        .select({
          id: activityLogs.id,
          entityId: activityLogs.entityId,
          actionTitle: activityLogs.actionTitle,
          details: activityLogs.details,
        })
        .from(activityLogs)
        .where(eq(activityLogs.workspaceId, actor.workspaceId));

      let scrubbedLogs = 0;
      for (const l of wsLogs) {
        const hay = `${l.actionTitle || ""} ${JSON.stringify(l.details || "")}`.toLowerCase();
        const matches =
          l.entityId === data.entityId ||
          piiNeedles.some((needle) => hay.includes(needle));
        if (matches) {
          await tx
            .update(activityLogs)
            .set({
              actionTitle: "Record erased (privacy request)",
              details: null,
            })
            .where(eq(activityLogs.id, l.id));
          scrubbedLogs++;
        }
      }

      // 5. Scrub import error reports & delete matching pending import sessions
      let scrubbedImportReports = 0;
      const impLogs = await tx
        .select({
          id: crmImportLogs.id,
          errorReportCsv: crmImportLogs.errorReportCsv,
        })
        .from(crmImportLogs)
        .where(eq(crmImportLogs.workspaceId, actor.workspaceId));
      for (const il of impLogs) {
        if (!il.errorReportCsv) continue;
        const lower = il.errorReportCsv.toLowerCase();
        if (piiNeedles.some((n) => lower.includes(n))) {
          const lines = il.errorReportCsv.split(/\r?\n/);
          const filtered = lines.map((line, idx) => {
            if (idx === 0) return line;
            const ll = line.toLowerCase();
            return piiNeedles.some((n) => ll.includes(n))
              ? "0,Erased Person,,,Removed by erasure request"
              : line;
          });
          await tx
            .update(crmImportLogs)
            .set({ errorReportCsv: filtered.join("\r\n") })
            .where(eq(crmImportLogs.id, il.id));
          scrubbedImportReports++;
        }
      }

      let deletedImportSessions = 0;
      const sessions = await tx
        .select({ id: crmImportSessions.id, rowsJson: crmImportSessions.rowsJson })
        .from(crmImportSessions)
        .where(eq(crmImportSessions.workspaceId, actor.workspaceId));
      for (const s of sessions) {
        const lower = String(s.rowsJson || "").toLowerCase();
        if (piiNeedles.some((n) => lower.includes(n))) {
          await tx
            .delete(crmImportSessions)
            .where(eq(crmImportSessions.id, s.id));
          deletedImportSessions++;
        }
      }

      // 6. Write PII-free erasure audit record (no name/email/phone/notes!)
      const counts = {
        deletedNotes: Number(delAct?.affectedRows ?? 0),
        scrubbedConsentLogs: Number(scrubConsent?.affectedRows ?? 0),
        scrubbedTasks,
        scrubbedActivityLogs: scrubbedLogs,
        scrubbedImportReports,
        deletedImportSessions,
      };
      const erasureLogId = uuidv4();
      await tx.insert(crmErasureLogs).values({
        id: erasureLogId,
        workspaceId: actor.workspaceId,
        entityType: data.entityType,
        entityRefHash: refHash,
        actorId: actor.id,
        reason: (data.reason || "Privacy erasure request").trim().slice(0, 255),
        summaryJson: counts,
        erasedAt: new Date(),
      });

      return { erasureLogId, entityType: data.entityType, entityRefHash: refHash, counts };
    });

    return summary;
  }

  async listErasureLogs(workspaceId: string) {
    return db
      .select({
        id: crmErasureLogs.id,
        entityType: crmErasureLogs.entityType,
        entityRefHash: crmErasureLogs.entityRefHash,
        actorId: crmErasureLogs.actorId,
        reason: crmErasureLogs.reason,
        summaryJson: crmErasureLogs.summaryJson,
        erasedAt: crmErasureLogs.erasedAt,
      })
      .from(crmErasureLogs)
      .where(eq(crmErasureLogs.workspaceId, workspaceId))
      .orderBy(desc(crmErasureLogs.erasedAt))
      .limit(50);
  }
}

export const crmPhase1BService = new CrmPhase1BService();
