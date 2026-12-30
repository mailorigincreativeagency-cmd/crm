import { v4 as uuidv4 } from "uuid";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  like,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  companies,
  contacts,
  crmActivities,
  crmConsentLogs,
  deals,
  leads,
  pipelineStages,
  taskAssignees,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";
import { isAdminRoleName } from "../roles/access-guards";
import {
  VERTICAL_PRESETS,
  isValidVerticalType,
  normalizeEmail,
  normalizePhoneDigits,
  type VerticalType,
} from "./crm.verticals";
import {
  crmPhase1BService,
  validateCustomFieldValues,
} from "./crm-phase1b.service";

const activityService = new ActivityService();

export type CrmScopeLevel = "ALL" | "TEAM" | "OWN";

export type CrmActor = {
  id: string;
  workspaceId: string;
  role?: string;
  permissions?: string[];
  teamId?: string | null;
  ipAddress?: string;
};

export type CrmActivityEntityType = "LEAD" | "COMPANY" | "CONTACT" | "DEAL";
export type CrmConsentEntityType = "LEAD" | "CONTACT";

export function resolveCrmScopeLevel(actor: CrmActor): CrmScopeLevel {
  const perms = actor.permissions ?? [];
  if (
    isAdminRoleName(actor.role) ||
    perms.includes("crm_scope_all") ||
    perms.includes("user_management")
  ) {
    return "ALL";
  }
  if (perms.includes("crm_scope_team")) {
    return "TEAM";
  }
  return "OWN";
}

async function getAllowedOwnerIds(
  actor: CrmActor,
): Promise<{ level: CrmScopeLevel; ownerIds: string[] | null }> {
  const level = resolveCrmScopeLevel(actor);
  if (level === "ALL") {
    return { level, ownerIds: null };
  }
  if (level === "TEAM" && actor.teamId) {
    const members = await db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, actor.workspaceId),
          eq(workspaceMembers.teamId, actor.teamId),
        ),
      );
    const ids = Array.from(new Set([actor.id, ...members.map((m) => m.userId)]));
    return { level, ownerIds: ids };
  }
  return { level, ownerIds: [actor.id] };
}

function scopeConditionForOwner(
  ownerColumn: any,
  ownerIds: string[] | null,
): SQL | null {
  if (ownerIds === null) return null;
  if (ownerIds.length === 1) return eq(ownerColumn, ownerIds[0]);
  return inArray(ownerColumn, ownerIds);
}

function isOwnerInScope(
  ownerId: string | null | undefined,
  ownerIds: string[] | null,
): boolean {
  if (ownerIds === null) return true;
  if (!ownerId) return false;
  return ownerIds.includes(ownerId);
}

async function assertOwnerInActorScope(
  actor: CrmActor,
  targetOwnerId?: string | null,
) {
  if (!targetOwnerId) return;
  await assertWorkspaceMember(actor.workspaceId, targetOwnerId);
  const { ownerIds } = await getAllowedOwnerIds(actor);
  if (ownerIds !== null && !ownerIds.includes(targetOwnerId)) {
    throw new AppError(
      "You cannot assign records to a user outside your visibility scope.",
      403,
      "OWNER_OUT_OF_SCOPE",
    );
  }
}

function clampPagination(rawPage?: unknown, rawPageSize?: unknown) {
  const page = Math.max(1, parseInt(String(rawPage ?? 1), 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, parseInt(String(rawPageSize ?? 25), 10) || 25),
  );
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function escapeLike(input: string): string {
  return input.replace(/[%_\\]/g, "\\$&");
}

function toDecimalString(val: unknown): string | null {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return n.toFixed(2);
}

async function assertWorkspaceMember(
  workspaceId: string,
  userId?: string | null,
) {
  if (!userId) return;
  const [row] = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, userId),
      ),
    )
    .limit(1);
  if (!row) {
    throw new AppError(
      "Selected owner is not a member of this workspace.",
      400,
      "INVALID_OWNER",
    );
  }
}

async function assertWorkspaceCompany(
  workspaceId: string,
  companyId?: string | null,
  executor: any = db,
) {
  if (!companyId) return null;
  const [row] = await executor
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(
      and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)),
    )
    .limit(1);
  if (!row) {
    throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
  }
  return row;
}

async function assertWorkspaceContact(
  workspaceId: string,
  contactId?: string | null,
  executor: any = db,
) {
  if (!contactId) return null;
  const [row] = await executor
    .select({
      id: contacts.id,
      companyId: contacts.companyId,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
    })
    .from(contacts)
    .where(
      and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)),
    )
    .limit(1);
  if (!row) {
    throw new AppError("Contact not found.", 404, "CONTACT_NOT_FOUND");
  }
  return row;
}

async function assertWorkspaceStage(
  workspaceId: string,
  stageId: string,
  executor: any = db,
) {
  const [row] = await executor
    .select()
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.workspaceId, workspaceId),
        eq(pipelineStages.id, stageId),
      ),
    )
    .limit(1);
  if (!row) {
    throw new AppError("Pipeline stage not found.", 404, "STAGE_NOT_FOUND");
  }
  return row;
}

function deriveStatusForStage(
  stage: { isWon: boolean; isLost: boolean },
  explicit?: "OPEN" | "WON" | "LOST",
): "OPEN" | "WON" | "LOST" {
  if (stage.isWon) return "WON";
  if (stage.isLost) return "LOST";
  return explicit ?? "OPEN";
}

async function fetchUserMap(ids: Array<string | null | undefined>) {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) {
    return new Map<string, { id: string; name: string; avatar: string | null }>();
  }
  const rows = await db
    .select({ id: users.id, name: users.name, avatar: users.avatar })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}

async function fetchCompanyMap(
  workspaceId: string,
  ids: Array<string | null | undefined>,
) {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) return new Map<string, { id: string; name: string }>();
  const rows = await db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(
      and(eq(companies.workspaceId, workspaceId), inArray(companies.id, unique)),
    );
  return new Map(rows.map((r) => [r.id, r]));
}

async function fetchContactMap(
  workspaceId: string,
  ids: Array<string | null | undefined>,
) {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) {
    return new Map<string, { id: string; name: string; email: string | null }>();
  }
  const rows = await db
    .select({
      id: contacts.id,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      email: contacts.email,
    })
    .from(contacts)
    .where(
      and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, unique)),
    );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: [r.firstName, r.lastName].filter(Boolean).join(" "),
        email: r.email,
      },
    ]),
  );
}

async function assertEntityInScope(
  actor: CrmActor,
  entityType: CrmActivityEntityType,
  entityId: string,
) {
  const { ownerIds } = await getAllowedOwnerIds(actor);

  if (entityType === "LEAD") {
    const [row] = await db
      .select({
        id: leads.id,
        label: leads.fullName,
        ownerId: leads.ownerId,
        companyId: leads.convertedCompanyId,
      })
      .from(leads)
      .where(
        and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, entityId)),
      )
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
    }
    return row;
  }
  if (entityType === "COMPANY") {
    const [row] = await db
      .select({
        id: companies.id,
        label: companies.name,
        ownerId: companies.ownerId,
      })
      .from(companies)
      .where(
        and(
          eq(companies.workspaceId, actor.workspaceId),
          eq(companies.id, entityId),
        ),
      )
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
    }
    return { ...row, companyId: row.id };
  }
  if (entityType === "DEAL") {
    const [row] = await db
      .select({
        id: deals.id,
        label: deals.title,
        ownerId: deals.ownerId,
        companyId: deals.companyId,
      })
      .from(deals)
      .where(
        and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, entityId)),
      )
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Deal not found.", 404, "DEAL_NOT_FOUND");
    }
    return row;
  }
  const [row] = await db
    .select({
      id: contacts.id,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      ownerId: contacts.ownerId,
      companyId: contacts.companyId,
    })
    .from(contacts)
    .where(
      and(
        eq(contacts.workspaceId, actor.workspaceId),
        eq(contacts.id, entityId),
      ),
    )
    .limit(1);
  if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
    throw new AppError("Contact not found.", 404, "CONTACT_NOT_FOUND");
  }
  return {
    id: row.id,
    label: [row.firstName, row.lastName].filter(Boolean).join(" "),
    ownerId: row.ownerId,
    companyId: row.companyId,
  };
}

function splitFullName(fullName: string): {
  firstName: string;
  lastName: string | null;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Contact", lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

function parseJsonArray(val: unknown): string[] | null {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function parseJsonObject<T>(val: unknown): T | null {
  if (val && typeof val === "object" && !Array.isArray(val)) return val as T;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === "object" ? (parsed as T) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function parseOptionalDateTime(val: unknown): Date | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const dt = new Date(String(val));
  if (Number.isNaN(dt.getTime())) {
    throw new AppError("Invalid date/time value.", 400, "VALIDATION_ERROR");
  }
  return dt;
}

function assertValidDob(dob: string | null | undefined) {
  if (!dob) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    throw new AppError("Date of birth must be YYYY-MM-DD.", 400, "VALIDATION_ERROR");
  }
  const dt = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) {
    throw new AppError("Invalid date of birth.", 400, "VALIDATION_ERROR");
  }
  const today = new Date().toISOString().slice(0, 10);
  if (dob > today) {
    throw new AppError(
      "Date of birth cannot be in the future.",
      400,
      "VALIDATION_ERROR",
    );
  }
}

async function getWorkspaceVerticalType(
  workspaceId: string,
): Promise<VerticalType> {
  const [ws] = await db
    .select({ verticalType: workspaces.verticalType })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return ws && isValidVerticalType(ws.verticalType) ? ws.verticalType : "SALES";
}

async function checkDuplicateLead(
  actor: CrmActor,
  emailNorm: string | null,
  phoneDigits: string | null,
  excludeLeadId?: string,
  altPhoneDigits: string | null = null,
) {
  const result = await findDuplicateLeadMatch(
    actor,
    emailNorm,
    phoneDigits,
    excludeLeadId,
    altPhoneDigits,
  );
  if (!result.duplicate) return;

  if (result.match) {
    throw new AppError(
      `A lead with this ${result.matchedBy.join(" and ")} already exists ("${result.match.fullName}").`,
      409,
      "DUPLICATE_LEAD",
      {
        matchedBy: result.matchedBy,
        match: result.match,
      },
    );
  }

  throw new AppError(
    `A lead with this ${result.matchedBy.join(" and ")} already exists in this workspace.`,
    409,
    "DUPLICATE_LEAD",
    {
      matchedBy: result.matchedBy,
      match: null,
    },
  );
}

async function findDuplicateLeadMatch(
  actor: CrmActor,
  emailNorm: string | null,
  phoneDigits: string | null,
  excludeLeadId?: string,
  altPhoneDigits: string | null = null,
): Promise<{
  duplicate: boolean;
  matchedBy: string[];
  match: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    status: string;
    ownerId: string | null;
  } | null;
}> {
  const matchClauses: SQL[] = [];
  if (emailNorm) matchClauses.push(eq(leads.emailNorm, emailNorm));
  if (phoneDigits) {
    matchClauses.push(eq(leads.phoneDigits, phoneDigits));
    matchClauses.push(eq(leads.altPhoneDigits, phoneDigits));
  }
  if (altPhoneDigits) {
    matchClauses.push(eq(leads.phoneDigits, altPhoneDigits));
    matchClauses.push(eq(leads.altPhoneDigits, altPhoneDigits));
  }
  if (matchClauses.length === 0) {
    return { duplicate: false, matchedBy: [], match: null };
  }

  const conds: SQL[] = [
    eq(leads.workspaceId, actor.workspaceId),
    or(...matchClauses)!,
  ];
  if (excludeLeadId) conds.push(ne(leads.id, excludeLeadId));

  const [match] = await db
    .select({
      id: leads.id,
      fullName: leads.fullName,
      email: leads.email,
      emailNorm: leads.emailNorm,
      phone: leads.phone,
      phoneDigits: leads.phoneDigits,
      altPhoneDigits: leads.altPhoneDigits,
      status: leads.status,
      ownerId: leads.ownerId,
    })
    .from(leads)
    .where(and(...conds))
    .limit(1);

  if (!match) return { duplicate: false, matchedBy: [], match: null };

  const matchedBy: string[] = [];
  if (emailNorm && match.emailNorm === emailNorm) matchedBy.push("email");
  const phoneMatched =
    (phoneDigits &&
      (match.phoneDigits === phoneDigits ||
        match.altPhoneDigits === phoneDigits)) ||
    (altPhoneDigits &&
      (match.phoneDigits === altPhoneDigits ||
        match.altPhoneDigits === altPhoneDigits));
  if (phoneMatched) matchedBy.push("phone");

  // Privacy guard: NEVER reveal another user's record details if caller cannot view it!
  const { ownerIds } = await getAllowedOwnerIds(actor);
  const canViewMatch = isOwnerInScope(match.ownerId, ownerIds);

  return {
    duplicate: true,
    matchedBy,
    match: canViewMatch
      ? {
          id: match.id,
          fullName: match.fullName,
          email: match.email,
          phone: match.phone,
          status: match.status,
          ownerId: match.ownerId,
        }
      : null,
  };
}

export class CrmService {
  // ==================== WORKSPACE VERTICAL SETUP ====================
  async getWorkspaceSetup(workspaceId: string) {
    const [ws] = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        verticalType: workspaces.verticalType,
        terminologyJson: workspaces.terminologyJson,
        servicesJson: workspaces.servicesJson,
        setupCompletedAt: workspaces.setupCompletedAt,
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!ws) {
      throw new AppError("Workspace not found.", 404, "WORKSPACE_NOT_FOUND");
    }

    const verticalType: VerticalType = isValidVerticalType(ws.verticalType)
      ? ws.verticalType
      : "SALES";
    const preset = VERTICAL_PRESETS[verticalType];
    const customTerminology = parseJsonObject<Record<string, string>>(
      ws.terminologyJson,
    );
    const customServices = parseJsonArray(ws.servicesJson);

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      verticalType,
      terminology: { ...preset.terminology, ...(customTerminology ?? {}) },
      services:
        customServices && customServices.length > 0
          ? customServices
          : preset.defaultServices,
      setupCompletedAt: ws.setupCompletedAt,
      presets: VERTICAL_PRESETS,
    };
  }

  async updateWorkspaceSetup(
    actor: CrmActor,
    data: {
      verticalType: VerticalType;
      services?: string[];
      applyDefaultStages?: boolean;
    },
  ) {
    const preset = VERTICAL_PRESETS[data.verticalType];
    const servicesList =
      data.services && data.services.length > 0
        ? Array.from(new Set(data.services.map((s) => s.trim()).filter(Boolean)))
        : preset.defaultServices;

    await db.transaction(async (tx) => {
      await tx
        .update(workspaces)
        .set({
          verticalType: data.verticalType,
          terminologyJson: preset.terminology,
          servicesJson: servicesList,
          setupCompletedAt: new Date(),
        })
        .where(eq(workspaces.id, actor.workspaceId));

      if (data.applyDefaultStages) {
        const [{ dealCount }] = await tx
          .select({ dealCount: count() })
          .from(deals)
          .where(eq(deals.workspaceId, actor.workspaceId));

        if (Number(dealCount ?? 0) === 0) {
          await tx
            .delete(pipelineStages)
            .where(eq(pipelineStages.workspaceId, actor.workspaceId));
          await tx.insert(pipelineStages).values(
            preset.defaultStages.map((s, idx) => ({
              id: uuidv4(),
              workspaceId: actor.workspaceId,
              name: s.name,
              color: s.color,
              position: idx,
              isWon: s.isWon,
              isLost: s.isLost,
              isActive: true,
            })),
          );
        } else {
          // Non-destructive: add missing preset stage names at the end
          const existing = await tx
            .select({
              name: pipelineStages.name,
              position: pipelineStages.position,
            })
            .from(pipelineStages)
            .where(eq(pipelineStages.workspaceId, actor.workspaceId));
          const names = new Set(existing.map((e) => e.name.toLowerCase()));
          let nextPos =
            existing.reduce((m, e) => Math.max(m, e.position), -1) + 1;
          for (const s of preset.defaultStages) {
            if (!names.has(s.name.toLowerCase())) {
              await tx.insert(pipelineStages).values({
                id: uuidv4(),
                workspaceId: actor.workspaceId,
                name: s.name,
                color: s.color,
                position: nextPos++,
                isWon: s.isWon,
                isLost: s.isLost,
                isActive: true,
              });
            }
          }
        }
      }
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Updated CRM vertical setup to ${preset.label}`,
      entityType: "workspace",
      entityId: actor.workspaceId,
      details: {
        verticalType: data.verticalType,
        applyDefaultStages: Boolean(data.applyDefaultStages),
      },
      ipAddress: actor.ipAddress,
    });

    return this.getWorkspaceSetup(actor.workspaceId);
  }

  // ==================== OWNERS ====================
  async listOwners(actor: CrmActor) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const conditions: SQL[] = [
      eq(workspaceMembers.workspaceId, actor.workspaceId),
      eq(users.userType, "INTERNAL"),
      eq(users.isActive, "Active"),
    ];
    if (ownerIds !== null) {
      conditions.push(inArray(users.id, ownerIds));
    }

    return db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(and(...conditions));
  }

  // ==================== LEADS ====================
  async checkLeadDuplicate(
    actor: CrmActor,
    params: {
      email?: string;
      phone?: string;
      altPhone?: string;
      excludeId?: string;
    },
  ) {
    const emailNorm = normalizeEmail(params.email);
    const phoneDigits = normalizePhoneDigits(params.phone);
    const altPhoneDigits = normalizePhoneDigits(params.altPhone);
    return findDuplicateLeadMatch(
      actor,
      emailNorm,
      phoneDigits && phoneDigits.length >= 5 ? phoneDigits : null,
      params.excludeId || undefined,
      altPhoneDigits && altPhoneDigits.length >= 5 ? altPhoneDigits : null,
    );
  }

  async listLeads(
    actor: CrmActor,
    query: {
      search?: string;
      status?: string;
      source?: string;
      ownerId?: string;
      city?: string;
      state?: string;
      service?: string;
      courseLevel?: string;
      intakeYear?: string;
      callOutcome?: string;
      preferredLanguage?: string;
      dateFrom?: string;
      dateTo?: string;
      sortBy?: string;
      sortDir?: string;
      customFilters?: Record<string, string>;
      page?: unknown;
      pageSize?: unknown;
    },
  ) {
    const { page, pageSize, offset } = clampPagination(
      query.page,
      query.pageSize,
    );
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const conditions: SQL[] = [eq(leads.workspaceId, actor.workspaceId)];

    const scopeCond = scopeConditionForOwner(leads.ownerId, ownerIds);
    if (scopeCond) conditions.push(scopeCond);

    if (query.status && query.status !== "ALL") {
      conditions.push(eq(leads.status, query.status as any));
    }
    if (query.source && query.source !== "ALL") {
      conditions.push(eq(leads.source, query.source as any));
    }
    if (query.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom)) {
      conditions.push(gte(leads.createdAt, new Date(`${query.dateFrom}T00:00:00.000Z`)));
    }
    if (query.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo)) {
      conditions.push(lte(leads.createdAt, new Date(`${query.dateTo}T23:59:59.999Z`)));
    }
    if (query.city && query.city.trim()) {
      conditions.push(like(leads.city, `%${escapeLike(query.city.trim())}%`));
    }
    if (query.state && query.state.trim()) {
      conditions.push(like(leads.state, `%${escapeLike(query.state.trim())}%`));
    }
    if (query.service && query.service.trim()) {
      conditions.push(
        like(leads.service, `%${escapeLike(query.service.trim())}%`),
      );
    }
    if (query.courseLevel && query.courseLevel !== "ALL") {
      conditions.push(eq(leads.courseLevel, query.courseLevel.trim()));
    }
    if (query.intakeYear && query.intakeYear !== "ALL") {
      const yr = parseInt(query.intakeYear, 10);
      if (Number.isFinite(yr)) conditions.push(eq(leads.intakeYear, yr));
    }
    if (query.callOutcome && query.callOutcome !== "ALL") {
      conditions.push(eq(leads.callOutcome, query.callOutcome.trim()));
    }
    if (query.preferredLanguage && query.preferredLanguage !== "ALL") {
      conditions.push(
        like(
          leads.preferredLanguage,
          `%${escapeLike(query.preferredLanguage.trim())}%`,
        ),
      );
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      if (ownerIds !== null && !ownerIds.includes(query.ownerId)) {
        return { items: [], total: 0, page, pageSize };
      }
      conditions.push(eq(leads.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const trimmed = query.search.trim();
      const pattern = `%${escapeLike(trimmed)}%`;
      const normEmail = normalizeEmail(trimmed);
      const normDigits = normalizePhoneDigits(trimmed);
      const searchConds: SQL[] = [
        like(leads.fullName, pattern),
        like(leads.companyName, pattern),
        like(leads.email, pattern),
        like(leads.phone, pattern),
        like(leads.altPhone, pattern),
        like(leads.city, pattern),
        like(leads.state, pattern),
        like(leads.service, pattern),
        like(leads.schoolCollege, pattern),
        like(leads.currentStatus, pattern),
        like(leads.medium, pattern),
        like(leads.campaign, pattern),
        like(leads.guardianName, pattern),
        like(leads.preferredCollege, pattern),
        like(leads.clientAccount, pattern),
      ];
      if (normEmail) {
        searchConds.push(like(leads.emailNorm, `%${escapeLike(normEmail)}%`));
      }
      if (normDigits && normDigits.length >= 4) {
        const digitPat = `%${escapeLike(normDigits)}%`;
        searchConds.push(like(leads.phoneDigits, digitPat));
        searchConds.push(like(leads.altPhoneDigits, digitPat));
        searchConds.push(like(leads.guardianPhoneDigits, digitPat));
      }
      conditions.push(or(...searchConds)!);
    }
    if (query.customFilters) {
      for (const [key, val] of Object.entries(query.customFilters)) {
        if (!val || !/^[a-z0-9_]+$/i.test(key)) continue;
        const jsonPath = `$.${key}`;
        conditions.push(
          sql`LOWER(JSON_UNQUOTE(JSON_EXTRACT(${leads.customFieldsJson}, ${jsonPath}))) = ${val.trim().toLowerCase()}`,
        );
      }
    }

    const dirFn = query.sortDir === "asc" ? asc : desc;
    let orderByExpr: any;
    switch (query.sortBy) {
      case "fullName":
        orderByExpr = dirFn(leads.fullName);
        break;
      case "updatedAt":
        orderByExpr = dirFn(leads.updatedAt);
        break;
      case "status":
        orderByExpr = dirFn(leads.status);
        break;
      case "nextFollowUpAt":
        orderByExpr =
          query.sortDir === "asc"
            ? sql`${leads.nextFollowUpAt} IS NULL ASC, ${leads.nextFollowUpAt} ASC`
            : sql`${leads.nextFollowUpAt} IS NULL ASC, ${leads.nextFollowUpAt} DESC`;
        break;
      case "createdAt":
      default:
        orderByExpr = dirFn(leads.createdAt);
        break;
    }

    const whereClause = and(...conditions);
    const [{ total }] = await db
      .select({ total: count() })
      .from(leads)
      .where(whereClause);

    const rows = await db
      .select()
      .from(leads)
      .where(whereClause)
      .orderBy(orderByExpr)
      .limit(pageSize)
      .offset(offset);

    const userMap = await fetchUserMap(rows.map((r) => r.ownerId));

    return {
      items: rows.map((r) => ({
        ...r,
        owner: r.ownerId ? userMap.get(r.ownerId) ?? null : null,
      })),
      total: Number(total ?? 0),
      page,
      pageSize,
    };
  }

  async getLeadById(actor: CrmActor, id: string) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const [row] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, id)))
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
    }
    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    return {
      ...row,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
    };
  }

  async createLead(actor: CrmActor, data: any) {
    await assertOwnerInActorScope(actor, data.ownerId);
    const verticalType = await getWorkspaceVerticalType(actor.workspaceId);

    const emailNorm = normalizeEmail(data.email);
    const phoneDigits = normalizePhoneDigits(data.phone);
    const altPhoneDigits = normalizePhoneDigits(data.altPhone);
    const guardianPhoneDigits = normalizePhoneDigits(data.guardianPhone);
    const guardianEmailNorm = normalizeEmail(data.guardianEmail);

    const hasValidPhone = Boolean(phoneDigits && phoneDigits.length >= 5);
    const hasValidEmail = Boolean(emailNorm);
    if (!hasValidPhone && !hasValidEmail) {
      throw new AppError(
        "Mobile number or email address is required.",
        400,
        "VALIDATION_ERROR",
      );
    }
    if (data.phone && !hasValidPhone) {
      throw new AppError(
        "Mobile number must contain at least 5 digits.",
        400,
        "VALIDATION_ERROR",
      );
    }
    assertValidDob(data.dob);

    await checkDuplicateLead(
      actor,
      emailNorm,
      phoneDigits,
      undefined,
      altPhoneDigits,
    );

    // Validate custom fields if defined
    const customFieldDefs = await crmPhase1BService.listCustomFields(
      actor.workspaceId,
    );
    const cfValidated = validateCustomFieldValues(
      customFieldDefs,
      data.customFields,
      { enforceRequired: true },
    );
    if (cfValidated.errors.length > 0) {
      throw new AppError(cfValidated.errors[0], 400, "VALIDATION_ERROR");
    }

    // Apply round-robin assignment rule if ownerId was not explicitly provided
    let resolvedOwnerId: string | null = data.ownerId ?? actor.id;
    let assignMeta: { ruleId: string | null; reason: string } | null = null;
    if (!data.ownerId) {
      const picked = await crmPhase1BService.pickAssigneeByRules(
        actor.workspaceId,
        { source: data.source ?? "OTHER", service: data.service, city: data.city },
      );
      if (picked.matched) {
        resolvedOwnerId = picked.assignedToId; // may be null => unassigned fallback
        assignMeta = { ruleId: picked.ruleId, reason: picked.reason };
      }
    }

    const id = uuidv4();
    const hasConsentUpdate =
      data.consentStatus !== undefined ||
      data.dndCall !== undefined ||
      data.dndWhatsapp !== undefined ||
      data.dndEmail !== undefined;

    await db.insert(leads).values({
      id,
      workspaceId: actor.workspaceId,
      fullName: data.fullName,
      companyName:
        verticalType === "EDUCATION" ? null : (data.companyName ?? null),
      email: data.email ?? null,
      emailNorm,
      phone: data.phone ?? null,
      phoneDigits,
      altPhone: data.altPhone ?? null,
      altPhoneDigits,
      city: data.city ?? null,
      state: data.state ?? null,
      dob: data.dob ?? null,
      guardianName: data.guardianName ?? null,
      guardianRelation: data.guardianRelation ?? null,
      guardianPhone: data.guardianPhone ?? null,
      guardianPhoneDigits,
      guardianEmail: data.guardianEmail ?? null,
      guardianEmailNorm,
      guardianConsentStatus:
        verticalType === "EDUCATION"
          ? (data.guardianConsentStatus ?? "UNKNOWN")
          : "UNKNOWN",
      currentStatus:
        verticalType === "EDUCATION" ? (data.currentStatus ?? null) : null,
      schoolCollege:
        verticalType === "EDUCATION" ? (data.schoolCollege ?? null) : null,
      age: verticalType === "EDUCATION" ? (data.age ?? null) : null,
      lastQualification: data.lastQualification ?? null,
      boardUniversity: data.boardUniversity ?? null,
      passingYear: data.passingYear ?? null,
      marksPercent: data.marksPercent ?? null,
      service: data.service ?? null,
      courseLevel: data.courseLevel ?? null,
      intakeYear: data.intakeYear ?? null,
      preferredCollege: data.preferredCollege ?? null,
      preferredCity: data.preferredCity ?? null,
      budget: toDecimalString(data.budget),
      designation: data.designation ?? null,
      industry: data.industry ?? null,
      companySize: data.companySize ?? null,
      requirement: data.requirement ?? null,
      expectedValue: toDecimalString(data.expectedValue),
      expectedCloseDate: data.expectedCloseDate ?? null,
      clientAccount: data.clientAccount ?? null,
      preferredLanguage: data.preferredLanguage ?? null,
      callOutcome: data.callOutcome ?? null,
      callbackAt: parseOptionalDateTime(data.callbackAt) ?? null,
      callAttempts: data.callAttempts ?? 0,
      nextFollowUpAt: parseOptionalDateTime(data.nextFollowUpAt) ?? null,
      source: data.source ?? "OTHER",
      medium: data.medium ?? null,
      campaign: data.campaign ?? null,
      status: data.status ?? "NEW",
      customFieldsJson:
        Object.keys(cfValidated.values).length > 0 ? cfValidated.values : null,
      consentStatus: data.consentStatus ?? "UNKNOWN",
      dndCall: Boolean(data.dndCall),
      dndWhatsapp: Boolean(data.dndWhatsapp),
      dndEmail: Boolean(data.dndEmail),
      consentSource: data.consentSource ?? null,
      consentUpdatedAt: hasConsentUpdate ? new Date() : null,
      notes: data.notes ?? null,
      ownerId: resolvedOwnerId,
      createdById: actor.id,
    });

    if (assignMeta) {
      await crmPhase1BService.logAssignment(
        actor.workspaceId,
        id,
        assignMeta.ruleId,
        resolvedOwnerId,
        assignMeta.reason,
      );
    }

    await db.insert(crmActivities).values({
      id: uuidv4(),
      workspaceId: actor.workspaceId,
      entityType: "LEAD",
      entityId: id,
      type: "STATUS_CHANGE",
      subject: "Lead created",
      body: `Created as "${data.status ?? "NEW"}"${data.source ? ` from ${String(data.source).replace(/_/g, " ")}` : ""}.`,
      visibility: "INTERNAL",
      createdById: actor.id,
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Created lead "${data.fullName}"`,
      entityType: "lead",
      entityId: id,
      ipAddress: actor.ipAddress,
    });

    // If round-robin assigned the lead to someone else and actor cannot view it,
    // return minimal record to avoid throwing 404 right after creation.
    if (resolvedOwnerId !== actor.id) {
      const [created] = await db
        .select()
        .from(leads)
        .where(eq(leads.id, id))
        .limit(1);
      return created;
    }

    return this.getLeadById(actor, id);
  }

  async updateLead(actor: CrmActor, id: string, data: any) {
    const existing = await this.getLeadById(actor, id);
    if (data.ownerId !== undefined) {
      await assertOwnerInActorScope(actor, data.ownerId);
    }
    const verticalType = await getWorkspaceVerticalType(actor.workspaceId);

    const nextEmailNorm =
      data.email !== undefined ? normalizeEmail(data.email) : undefined;
    const nextPhoneDigits =
      data.phone !== undefined ? normalizePhoneDigits(data.phone) : undefined;
    const nextAltPhoneDigits =
      data.altPhone !== undefined
        ? normalizePhoneDigits(data.altPhone)
        : undefined;

    if (data.email !== undefined || data.phone !== undefined) {
      const effectiveEmail =
        nextEmailNorm !== undefined ? nextEmailNorm : existing.emailNorm;
      const effectivePhone =
        nextPhoneDigits !== undefined ? nextPhoneDigits : existing.phoneDigits;
      const hasEffPhone = Boolean(effectivePhone && effectivePhone.length >= 5);
      if (!effectiveEmail && !hasEffPhone) {
        throw new AppError(
          "Mobile number or email address is required.",
          400,
          "VALIDATION_ERROR",
        );
      }
      if (data.phone && (!nextPhoneDigits || nextPhoneDigits.length < 5)) {
        throw new AppError(
          "Mobile number must contain at least 5 digits.",
          400,
          "VALIDATION_ERROR",
        );
      }
    }
    if (data.dob !== undefined) assertValidDob(data.dob);

    const emailChanging =
      nextEmailNorm !== undefined && nextEmailNorm !== existing.emailNorm;
    const phoneChanging =
      nextPhoneDigits !== undefined && nextPhoneDigits !== existing.phoneDigits;
    const altPhoneChanging =
      nextAltPhoneDigits !== undefined &&
      nextAltPhoneDigits !== existing.altPhoneDigits;
    if (emailChanging || phoneChanging || altPhoneChanging) {
      await checkDuplicateLead(
        actor,
        emailChanging ? nextEmailNorm : null,
        phoneChanging ? nextPhoneDigits : null,
        id,
        altPhoneChanging ? nextAltPhoneDigits : null,
      );
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "fullName",
      "companyName",
      "email",
      "phone",
      "altPhone",
      "city",
      "state",
      "dob",
      "guardianName",
      "guardianRelation",
      "guardianPhone",
      "guardianEmail",
      "guardianConsentStatus",
      "currentStatus",
      "schoolCollege",
      "age",
      "lastQualification",
      "boardUniversity",
      "passingYear",
      "marksPercent",
      "service",
      "courseLevel",
      "intakeYear",
      "preferredCollege",
      "preferredCity",
      "designation",
      "industry",
      "companySize",
      "requirement",
      "expectedCloseDate",
      "clientAccount",
      "preferredLanguage",
      "callOutcome",
      "callAttempts",
      "source",
      "medium",
      "campaign",
      "status",
      "consentStatus",
      "dndCall",
      "dndWhatsapp",
      "dndEmail",
      "consentSource",
      "notes",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.email !== undefined) patch.emailNorm = normalizeEmail(data.email);
    if (data.phone !== undefined) {
      patch.phoneDigits = normalizePhoneDigits(data.phone);
    }
    if (data.altPhone !== undefined) {
      patch.altPhoneDigits = normalizePhoneDigits(data.altPhone);
    }
    if (data.guardianPhone !== undefined) {
      patch.guardianPhoneDigits = normalizePhoneDigits(data.guardianPhone);
    }
    if (data.guardianEmail !== undefined) {
      patch.guardianEmailNorm = normalizeEmail(data.guardianEmail);
    }
    if (data.budget !== undefined) patch.budget = toDecimalString(data.budget);
    if (data.expectedValue !== undefined) {
      patch.expectedValue = toDecimalString(data.expectedValue);
    }
    if (data.callbackAt !== undefined) {
      patch.callbackAt = parseOptionalDateTime(data.callbackAt);
    }
    if (data.nextFollowUpAt !== undefined) {
      patch.nextFollowUpAt = parseOptionalDateTime(data.nextFollowUpAt);
    }
    if (data.customFields !== undefined) {
      const customFieldDefs = await crmPhase1BService.listCustomFields(
        actor.workspaceId,
      );
      const existingCf = parseJsonObject<Record<string, unknown>>(
        existing.customFieldsJson,
      ) ?? {};
      const merged = { ...existingCf, ...(data.customFields || {}) };
      const cfValidated = validateCustomFieldValues(customFieldDefs, merged, {
        enforceRequired: false,
      });
      if (cfValidated.errors.length > 0) {
        throw new AppError(cfValidated.errors[0], 400, "VALIDATION_ERROR");
      }
      patch.customFieldsJson =
        Object.keys(cfValidated.values).length > 0 ? cfValidated.values : null;
    }
    if (
      data.consentStatus !== undefined ||
      data.dndCall !== undefined ||
      data.dndWhatsapp !== undefined ||
      data.dndEmail !== undefined
    ) {
      patch.consentUpdatedAt = new Date();
    }

    await db
      .update(leads)
      .set(patch)
      .where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, id)));

    if (patch.status && patch.status !== existing.status) {
      await db.insert(crmActivities).values({
        id: uuidv4(),
        workspaceId: actor.workspaceId,
        entityType: "LEAD",
        entityId: id,
        type: "STATUS_CHANGE",
        subject: "Stage changed",
        body: `Moved from "${existing.status}" to "${patch.status}".`,
        visibility: "INTERNAL",
        createdById: actor.id,
      });
    }

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Updated lead "${patch.fullName ?? existing.fullName}"`,
      entityType: "lead",
      entityId: id,
      details: { fields: Object.keys(patch) },
      ipAddress: actor.ipAddress,
    });

    return this.getLeadById(actor, id);
  }

  async deleteLead(actor: CrmActor, id: string) {
    const existing = await this.getLeadById(actor, id);
    await db.transaction(async (tx) => {
      await tx
        .delete(crmActivities)
        .where(
          and(
            eq(crmActivities.workspaceId, actor.workspaceId),
            eq(crmActivities.entityType, "LEAD"),
            eq(crmActivities.entityId, id),
          ),
        );
      await tx
        .delete(crmConsentLogs)
        .where(
          and(
            eq(crmConsentLogs.workspaceId, actor.workspaceId),
            eq(crmConsentLogs.entityType, "LEAD"),
            eq(crmConsentLogs.entityId, id),
          ),
        );
      await tx
        .delete(leads)
        .where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, id)));
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Delete",
      actionTitle: `Deleted lead "${existing.fullName}"`,
      entityType: "lead",
      entityId: id,
      ipAddress: actor.ipAddress,
    });
  }

  async convertLead(actor: CrmActor, id: string, data: any) {
    const lead = await this.getLeadById(actor, id);
    if (lead.status === "CONVERTED" || lead.convertedAt) {
      throw new AppError(
        "This lead has already been converted.",
        409,
        "LEAD_ALREADY_CONVERTED",
      );
    }
    const verticalType = await getWorkspaceVerticalType(actor.workspaceId);

    const result = await db.transaction(async (tx) => {
      let companyId: string | null = null;
      let contactId: string | null = null;
      let dealId: string | null = null;

      if (data.existingCompanyId) {
        const comp = await assertWorkspaceCompany(
          actor.workspaceId,
          data.existingCompanyId,
          tx,
        );
        companyId = comp!.id;
      } else if (data.createCompany && verticalType !== "EDUCATION") {
        companyId = uuidv4();
        const name = (
          data.companyName ||
          lead.companyName ||
          lead.fullName
        ).trim();
        await tx.insert(companies).values({
          id: companyId,
          workspaceId: actor.workspaceId,
          name,
          industry: lead.industry ?? null,
          city: lead.city ?? null,
          state: lead.state ?? null,
          phone: lead.phone ?? null,
          email: lead.email ?? null,
          status: "PROSPECT",
          ownerId: lead.ownerId ?? actor.id,
          createdById: actor.id,
        });
      }

      if (data.createContact) {
        contactId = uuidv4();
        const { firstName, lastName } = splitFullName(lead.fullName);
        await tx.insert(contacts).values({
          id: contactId,
          workspaceId: actor.workspaceId,
          companyId,
          firstName,
          lastName,
          email: lead.email ?? null,
          emailNorm: normalizeEmail(lead.email),
          phone: lead.phone ?? null,
          phoneDigits: normalizePhoneDigits(lead.phone),
          city: lead.city ?? null,
          state: lead.state ?? null,
          contactType: verticalType === "EDUCATION" ? "STUDENT" : "GENERAL",
          jobTitle: lead.designation ?? null,
          consentStatus: lead.consentStatus ?? "UNKNOWN",
          dndCall: Boolean(lead.dndCall),
          dndWhatsapp: Boolean(lead.dndWhatsapp),
          dndEmail: Boolean(lead.dndEmail),
          consentSource: lead.consentSource ?? null,
          consentUpdatedAt: lead.consentUpdatedAt ?? null,
          isPrimary: Boolean(companyId),
          isClientVisible: false,
          ownerId: lead.ownerId ?? actor.id,
          createdById: actor.id,
        });
      }

      if (data.createDeal) {
        let stage: any = null;
        if (data.stageId) {
          stage = await assertWorkspaceStage(
            actor.workspaceId,
            data.stageId,
            tx,
          );
        } else {
          const [firstOpen] = await tx
            .select()
            .from(pipelineStages)
            .where(
              and(
                eq(pipelineStages.workspaceId, actor.workspaceId),
                eq(pipelineStages.isActive, true),
                eq(pipelineStages.isWon, false),
                eq(pipelineStages.isLost, false),
              ),
            )
            .orderBy(asc(pipelineStages.position))
            .limit(1);
          if (!firstOpen) {
            throw new AppError(
              "No active pipeline stage exists. Create a stage first.",
              400,
              "NO_PIPELINE_STAGE",
            );
          }
          stage = firstOpen;
        }

        const [{ maxPos }] = await tx
          .select({
            maxPos: sql<number>`COALESCE(MAX(${deals.position}), -1)`,
          })
          .from(deals)
          .where(
            and(
              eq(deals.workspaceId, actor.workspaceId),
              eq(deals.stageId, stage.id),
            ),
          );

        dealId = uuidv4();
        const dealTitle =
          data.dealTitle?.trim() ||
          [lead.companyName || lead.fullName, lead.service || "Opportunity"]
            .filter(Boolean)
            .join(" — ");
        const value =
          toDecimalString(
            data.dealValue ?? lead.expectedValue ?? lead.budget ?? 0,
          ) ?? "0.00";

        await tx.insert(deals).values({
          id: dealId,
          workspaceId: actor.workspaceId,
          companyId,
          primaryContactId: contactId,
          stageId: stage.id,
          title: dealTitle,
          service: data.dealService ?? lead.service ?? null,
          value,
          currency: data.dealCurrency || "INR",
          expectedCloseDate:
            data.expectedCloseDate ?? lead.expectedCloseDate ?? null,
          status: deriveStatusForStage(stage),
          position: Number(maxPos ?? -1) + 1,
          ownerId: lead.ownerId ?? actor.id,
          createdById: actor.id,
        });
      }

      const now = new Date();
      await tx
        .update(leads)
        .set({
          status: "CONVERTED",
          convertedCompanyId: companyId,
          convertedContactId: contactId,
          convertedDealId: dealId,
          convertedAt: now,
        })
        .where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, id)));

      await tx.insert(crmActivities).values({
        id: uuidv4(),
        workspaceId: actor.workspaceId,
        entityType: "LEAD",
        entityId: id,
        type: "STATUS_CHANGE",
        subject: "Lead converted",
        body: `Converted lead "${lead.fullName}" (${[
          companyId ? "company" : null,
          contactId ? "contact" : null,
          dealId ? "deal" : null,
        ]
          .filter(Boolean)
          .join(", ")}).`,
        visibility: "INTERNAL",
        createdById: actor.id,
        occurredAt: now,
      });

      return { companyId, contactId, dealId };
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Converted lead "${lead.fullName}"`,
      entityType: "lead",
      entityId: id,
      details: result,
      ipAddress: actor.ipAddress,
    });

    return {
      lead: await this.getLeadById(actor, id),
      ...result,
    };
  }

  // ==================== COMPANIES ====================
  async listCompanies(
    actor: CrmActor,
    query: {
      search?: string;
      status?: string;
      ownerId?: string;
      page?: unknown;
      pageSize?: unknown;
    },
  ) {
    const { page, pageSize, offset } = clampPagination(
      query.page,
      query.pageSize,
    );
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const conditions: SQL[] = [eq(companies.workspaceId, actor.workspaceId)];

    const scopeCond = scopeConditionForOwner(companies.ownerId, ownerIds);
    if (scopeCond) conditions.push(scopeCond);

    if (query.status && query.status !== "ALL") {
      conditions.push(eq(companies.status, query.status as any));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      if (ownerIds !== null && !ownerIds.includes(query.ownerId)) {
        return { items: [], total: 0, page, pageSize };
      }
      conditions.push(eq(companies.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const pattern = `%${escapeLike(query.search.trim())}%`;
      conditions.push(
        or(
          like(companies.name, pattern),
          like(companies.industry, pattern),
          like(companies.institutionType, pattern),
          like(companies.gstNumber, pattern),
          like(companies.city, pattern),
          like(companies.state, pattern),
          like(companies.coursesOffered, pattern),
          like(companies.contactPerson, pattern),
          like(companies.email, pattern),
          like(companies.phone, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);
    const [{ total }] = await db
      .select({ total: count() })
      .from(companies)
      .where(whereClause);

    const rows = await db
      .select()
      .from(companies)
      .where(whereClause)
      .orderBy(desc(companies.createdAt))
      .limit(pageSize)
      .offset(offset);

    const companyIds = rows.map((r) => r.id);
    const contactCounts = new Map<string, number>();
    const clientUserCounts = new Map<string, number>();

    if (companyIds.length > 0) {
      const cRows = await db
        .select({ companyId: contacts.companyId, cnt: count() })
        .from(contacts)
        .where(
          and(
            eq(contacts.workspaceId, actor.workspaceId),
            inArray(contacts.companyId, companyIds),
          ),
        )
        .groupBy(contacts.companyId);
      for (const r of cRows) {
        if (r.companyId) contactCounts.set(r.companyId, Number(r.cnt ?? 0));
      }

      const uRows = await db
        .select({ companyId: users.companyId, cnt: count() })
        .from(users)
        .where(inArray(users.companyId, companyIds))
        .groupBy(users.companyId);
      for (const r of uRows) {
        if (r.companyId) clientUserCounts.set(r.companyId, Number(r.cnt ?? 0));
      }
    }

    const userMap = await fetchUserMap(rows.map((r) => r.ownerId));

    return {
      items: rows.map((r) => ({
        ...r,
        owner: r.ownerId ? userMap.get(r.ownerId) ?? null : null,
        contactCount: contactCounts.get(r.id) ?? 0,
        clientUserCount: clientUserCounts.get(r.id) ?? 0,
      })),
      total: Number(total ?? 0),
      page,
      pageSize,
    };
  }

  async getCompanyById(actor: CrmActor, id: string) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const [row] = await db
      .select()
      .from(companies)
      .where(
        and(
          eq(companies.workspaceId, actor.workspaceId),
          eq(companies.id, id),
        ),
      )
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
    }

    const contactConds: SQL[] = [
      eq(contacts.workspaceId, actor.workspaceId),
      eq(contacts.companyId, id),
    ];
    const ctScope = scopeConditionForOwner(contacts.ownerId, ownerIds);
    if (ctScope) contactConds.push(ctScope);

    const companyContacts = await db
      .select()
      .from(contacts)
      .where(and(...contactConds))
      .orderBy(desc(contacts.isPrimary), desc(contacts.createdAt));

    const [{ clientUserCount }] = await db
      .select({ clientUserCount: count() })
      .from(users)
      .where(eq(users.companyId, id));

    const userMap = await fetchUserMap([row.ownerId, row.createdById]);

    return {
      ...row,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
      contactCount: companyContacts.length,
      clientUserCount: Number(clientUserCount ?? 0),
      contacts: companyContacts,
    };
  }

  async createCompany(actor: CrmActor, data: any) {
    await assertOwnerInActorScope(actor, data.ownerId);
    const id = uuidv4();
    await db.insert(companies).values({
      id,
      workspaceId: actor.workspaceId,
      name: data.name,
      industry: data.industry ?? null,
      institutionType: data.institutionType ?? null,
      gstNumber: data.gstNumber ?? null,
      city: data.city ?? null,
      state: data.state ?? null,
      coursesOffered: data.coursesOffered ?? null,
      contactPerson: data.contactPerson ?? null,
      website: data.website ?? null,
      phone: data.phone ?? null,
      email: data.email ?? null,
      address: data.address ?? null,
      status: data.status ?? "PROSPECT",
      ownerId: data.ownerId ?? actor.id,
      createdById: actor.id,
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Created company "${data.name}"`,
      entityType: "company",
      entityId: id,
      ipAddress: actor.ipAddress,
    });

    return this.getCompanyById(actor, id);
  }

  async updateCompany(actor: CrmActor, id: string, data: any) {
    const existing = await this.getCompanyById(actor, id);
    if (data.ownerId !== undefined) {
      await assertOwnerInActorScope(actor, data.ownerId);
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "name",
      "industry",
      "institutionType",
      "gstNumber",
      "city",
      "state",
      "coursesOffered",
      "contactPerson",
      "website",
      "phone",
      "email",
      "address",
      "status",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }

    await db
      .update(companies)
      .set(patch)
      .where(
        and(eq(companies.workspaceId, actor.workspaceId), eq(companies.id, id)),
      );

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Updated company "${patch.name ?? existing.name}"`,
      entityType: "company",
      entityId: id,
      details: { fields: Object.keys(patch) },
      ipAddress: actor.ipAddress,
    });

    return this.getCompanyById(actor, id);
  }

  async deleteCompany(actor: CrmActor, id: string) {
    const existing = await this.getCompanyById(actor, id);

    const [{ clientCount }] = await db
      .select({ clientCount: count() })
      .from(users)
      .where(eq(users.companyId, id));

    if (Number(clientCount ?? 0) > 0) {
      throw new AppError(
        "Cannot delete a company that has linked client users. Reassign or remove those client accounts first.",
        409,
        "COMPANY_HAS_CLIENT_USERS",
      );
    }

    try {
      await db.transaction(async (tx) => {
        await tx
          .delete(crmActivities)
          .where(
            and(
              eq(crmActivities.workspaceId, actor.workspaceId),
              eq(crmActivities.entityType, "COMPANY"),
              eq(crmActivities.entityId, id),
            ),
          );
        await tx
          .delete(companies)
          .where(
            and(
              eq(companies.workspaceId, actor.workspaceId),
              eq(companies.id, id),
            ),
          );
      });
    } catch (err: any) {
      const code = err?.code || err?.cause?.code;
      const errno = err?.errno || err?.cause?.errno;
      if (code === "ER_ROW_IS_REFERENCED_2" || errno === 1451) {
        throw new AppError(
          "Cannot delete a company that has linked client users. Reassign or remove those client accounts first.",
          409,
          "COMPANY_HAS_CLIENT_USERS",
        );
      }
      throw err;
    }

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Delete",
      actionTitle: `Deleted company "${existing.name}"`,
      entityType: "company",
      entityId: id,
      ipAddress: actor.ipAddress,
    });
  }

  // ==================== CONTACTS ====================
  async listContacts(
    actor: CrmActor,
    query: {
      search?: string;
      companyId?: string;
      contactType?: string;
      ownerId?: string;
      page?: unknown;
      pageSize?: unknown;
    },
  ) {
    const { page, pageSize, offset } = clampPagination(
      query.page,
      query.pageSize,
    );
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const conditions: SQL[] = [eq(contacts.workspaceId, actor.workspaceId)];

    const scopeCond = scopeConditionForOwner(contacts.ownerId, ownerIds);
    if (scopeCond) conditions.push(scopeCond);

    if (query.companyId && query.companyId !== "ALL") {
      conditions.push(eq(contacts.companyId, query.companyId));
    }
    if (query.contactType && query.contactType !== "ALL") {
      conditions.push(eq(contacts.contactType, query.contactType as any));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      if (ownerIds !== null && !ownerIds.includes(query.ownerId)) {
        return { items: [], total: 0, page, pageSize };
      }
      conditions.push(eq(contacts.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const trimmed = query.search.trim();
      const pattern = `%${escapeLike(trimmed)}%`;
      const normEmail = normalizeEmail(trimmed);
      const normDigits = normalizePhoneDigits(trimmed);
      const searchConds: SQL[] = [
        like(contacts.firstName, pattern),
        like(contacts.lastName, pattern),
        like(contacts.email, pattern),
        like(contacts.phone, pattern),
        like(contacts.city, pattern),
        like(contacts.state, pattern),
        like(contacts.relation, pattern),
        like(contacts.jobTitle, pattern),
      ];
      if (normEmail) {
        searchConds.push(
          like(contacts.emailNorm, `%${escapeLike(normEmail)}%`),
        );
      }
      if (normDigits && normDigits.length >= 4) {
        searchConds.push(
          like(contacts.phoneDigits, `%${escapeLike(normDigits)}%`),
        );
      }
      conditions.push(or(...searchConds)!);
    }

    const whereClause = and(...conditions);
    const [{ total }] = await db
      .select({ total: count() })
      .from(contacts)
      .where(whereClause);

    const rows = await db
      .select()
      .from(contacts)
      .where(whereClause)
      .orderBy(desc(contacts.createdAt))
      .limit(pageSize)
      .offset(offset);

    const userMap = await fetchUserMap(rows.map((r) => r.ownerId));
    const companyMap = await fetchCompanyMap(
      actor.workspaceId,
      rows.map((r) => r.companyId),
    );

    return {
      items: rows.map((r) => ({
        ...r,
        owner: r.ownerId ? userMap.get(r.ownerId) ?? null : null,
        company: r.companyId ? companyMap.get(r.companyId) ?? null : null,
      })),
      total: Number(total ?? 0),
      page,
      pageSize,
    };
  }

  async getContactById(actor: CrmActor, id: string) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const [row] = await db
      .select()
      .from(contacts)
      .where(
        and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, id)),
      )
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Contact not found.", 404, "CONTACT_NOT_FOUND");
    }

    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    const companyMap = await fetchCompanyMap(actor.workspaceId, [row.companyId]);

    return {
      ...row,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
      company: row.companyId ? companyMap.get(row.companyId) ?? null : null,
    };
  }

  async createContact(actor: CrmActor, data: any) {
    await assertOwnerInActorScope(actor, data.ownerId);
    await assertWorkspaceCompany(actor.workspaceId, data.companyId);

    const id = uuidv4();
    const hasConsentUpdate =
      data.consentStatus !== undefined ||
      data.dndCall !== undefined ||
      data.dndWhatsapp !== undefined ||
      data.dndEmail !== undefined;

    await db.insert(contacts).values({
      id,
      workspaceId: actor.workspaceId,
      companyId: data.companyId ?? null,
      firstName: data.firstName,
      lastName: data.lastName ?? null,
      email: data.email ?? null,
      emailNorm: normalizeEmail(data.email),
      phone: data.phone ?? null,
      phoneDigits: normalizePhoneDigits(data.phone),
      city: data.city ?? null,
      state: data.state ?? null,
      contactType: data.contactType ?? "GENERAL",
      relation: data.relation ?? null,
      jobTitle: data.jobTitle ?? null,
      isPrimary: Boolean(data.isPrimary),
      isClientVisible: Boolean(data.isClientVisible),
      consentStatus: data.consentStatus ?? "UNKNOWN",
      dndCall: Boolean(data.dndCall),
      dndWhatsapp: Boolean(data.dndWhatsapp),
      dndEmail: Boolean(data.dndEmail),
      consentSource: data.consentSource ?? null,
      consentUpdatedAt: hasConsentUpdate ? new Date() : null,
      ownerId: data.ownerId ?? actor.id,
      createdById: actor.id,
    });

    const fullName = [data.firstName, data.lastName].filter(Boolean).join(" ");
    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Created contact "${fullName}"`,
      entityType: "contact",
      entityId: id,
      ipAddress: actor.ipAddress,
    });

    return this.getContactById(actor, id);
  }

  async updateContact(actor: CrmActor, id: string, data: any) {
    const existing = await this.getContactById(actor, id);
    if (data.ownerId !== undefined) {
      await assertOwnerInActorScope(actor, data.ownerId);
    }
    if (data.companyId !== undefined) {
      await assertWorkspaceCompany(actor.workspaceId, data.companyId);
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "companyId",
      "firstName",
      "lastName",
      "email",
      "phone",
      "city",
      "state",
      "contactType",
      "relation",
      "jobTitle",
      "isPrimary",
      "isClientVisible",
      "consentStatus",
      "dndCall",
      "dndWhatsapp",
      "dndEmail",
      "consentSource",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.email !== undefined) patch.emailNorm = normalizeEmail(data.email);
    if (data.phone !== undefined) {
      patch.phoneDigits = normalizePhoneDigits(data.phone);
    }
    if (
      data.consentStatus !== undefined ||
      data.dndCall !== undefined ||
      data.dndWhatsapp !== undefined ||
      data.dndEmail !== undefined
    ) {
      patch.consentUpdatedAt = new Date();
    }

    await db
      .update(contacts)
      .set(patch)
      .where(
        and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, id)),
      );

    const fullName = [
      patch.firstName ?? existing.firstName,
      patch.lastName !== undefined ? patch.lastName : existing.lastName,
    ]
      .filter(Boolean)
      .join(" ");

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Updated contact "${fullName}"`,
      entityType: "contact",
      entityId: id,
      details: { fields: Object.keys(patch) },
      ipAddress: actor.ipAddress,
    });

    return this.getContactById(actor, id);
  }

  async deleteContact(actor: CrmActor, id: string) {
    const existing = await this.getContactById(actor, id);
    await db.transaction(async (tx) => {
      await tx
        .delete(crmActivities)
        .where(
          and(
            eq(crmActivities.workspaceId, actor.workspaceId),
            eq(crmActivities.entityType, "CONTACT"),
            eq(crmActivities.entityId, id),
          ),
        );
      await tx
        .delete(crmConsentLogs)
        .where(
          and(
            eq(crmConsentLogs.workspaceId, actor.workspaceId),
            eq(crmConsentLogs.entityType, "CONTACT"),
            eq(crmConsentLogs.entityId, id),
          ),
        );
      await tx
        .delete(contacts)
        .where(
          and(eq(contacts.workspaceId, actor.workspaceId), eq(contacts.id, id)),
        );
    });

    const fullName = [existing.firstName, existing.lastName]
      .filter(Boolean)
      .join(" ");
    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Delete",
      actionTitle: `Deleted contact "${fullName}"`,
      entityType: "contact",
      entityId: id,
      ipAddress: actor.ipAddress,
    });
  }

  // ==================== CONSENT & DND LOGS ====================
  async listConsentLogs(
    actor: CrmActor,
    entityType: CrmConsentEntityType,
    entityId: string,
  ) {
    await assertEntityInScope(actor, entityType, entityId);
    const rows = await db
      .select()
      .from(crmConsentLogs)
      .where(
        and(
          eq(crmConsentLogs.workspaceId, actor.workspaceId),
          eq(crmConsentLogs.entityType, entityType),
          eq(crmConsentLogs.entityId, entityId),
        ),
      )
      .orderBy(desc(crmConsentLogs.capturedAt));

    const userMap = await fetchUserMap(rows.map((r) => r.capturedById));
    return rows.map((r) => ({
      ...r,
      capturedBy: r.capturedById ? userMap.get(r.capturedById) ?? null : null,
    }));
  }

  async recordConsent(
    actor: CrmActor,
    data: {
      entityType: CrmConsentEntityType;
      entityId: string;
      channel: "CALL" | "WHATSAPP" | "EMAIL" | "ALL";
      status: "GRANTED" | "WITHDRAWN";
      purpose?: string | null;
      source?: string | null;
      proofNote?: string | null;
    },
  ) {
    await assertEntityInScope(actor, data.entityType, data.entityId);

    const logId = uuidv4();
    const now = new Date();
    const isWithdrawn = data.status === "WITHDRAWN";

    await db.transaction(async (tx) => {
      await tx.insert(crmConsentLogs).values({
        id: logId,
        workspaceId: actor.workspaceId,
        entityType: data.entityType,
        entityId: data.entityId,
        channel: data.channel,
        status: data.status,
        purpose: data.purpose ?? null,
        source: data.source ?? null,
        proofNote: data.proofNote ?? null,
        capturedById: actor.id,
        ipAddress: actor.ipAddress ?? null,
        capturedAt: now,
      });

      const patch: Record<string, any> = {
        consentUpdatedAt: now,
        consentSource: data.source ?? "manual",
      };
      if (data.channel === "ALL") {
        patch.consentStatus = data.status;
        patch.dndCall = isWithdrawn;
        patch.dndWhatsapp = isWithdrawn;
        patch.dndEmail = isWithdrawn;
      } else if (data.channel === "CALL") {
        patch.dndCall = isWithdrawn;
        if (data.status === "GRANTED") patch.consentStatus = "GRANTED";
      } else if (data.channel === "WHATSAPP") {
        patch.dndWhatsapp = isWithdrawn;
        if (data.status === "GRANTED") patch.consentStatus = "GRANTED";
      } else if (data.channel === "EMAIL") {
        patch.dndEmail = isWithdrawn;
        if (data.status === "GRANTED") patch.consentStatus = "GRANTED";
      }

      if (data.entityType === "LEAD") {
        await tx
          .update(leads)
          .set(patch)
          .where(
            and(
              eq(leads.workspaceId, actor.workspaceId),
              eq(leads.id, data.entityId),
            ),
          );
      } else {
        await tx
          .update(contacts)
          .set(patch)
          .where(
            and(
              eq(contacts.workspaceId, actor.workspaceId),
              eq(contacts.id, data.entityId),
            ),
          );
      }
    });

    const entity =
      data.entityType === "LEAD"
        ? await this.getLeadById(actor, data.entityId)
        : await this.getContactById(actor, data.entityId);

    const logs = await this.listConsentLogs(
      actor,
      data.entityType,
      data.entityId,
    );
    return { entity, log: logs[0], logs };
  }

  // ==================== PIPELINE STAGES ====================
  async listPipelineStages(workspaceId: string) {
    return db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.workspaceId, workspaceId))
      .orderBy(asc(pipelineStages.position), asc(pipelineStages.createdAt));
  }

  async createPipelineStage(actor: CrmActor, data: any) {
    const id = uuidv4();
    let position = data.position;
    if (position === undefined) {
      const [{ maxPos }] = await db
        .select({
          maxPos: sql<number>`COALESCE(MAX(${pipelineStages.position}), -1)`,
        })
        .from(pipelineStages)
        .where(eq(pipelineStages.workspaceId, actor.workspaceId));
      position = Number(maxPos ?? -1) + 1;
    }

    try {
      await db.insert(pipelineStages).values({
        id,
        workspaceId: actor.workspaceId,
        name: data.name,
        position,
        color: data.color ?? "#64748b",
        isWon: Boolean(data.isWon),
        isLost: Boolean(data.isLost),
        isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
      });
    } catch (err: any) {
      const code = err?.code || err?.cause?.code;
      if (code === "ER_DUP_ENTRY") {
        throw new AppError(
          "A pipeline stage with this name already exists.",
          409,
          "STAGE_DUPLICATE",
        );
      }
      throw err;
    }

    const [created] = await db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.id, id))
      .limit(1);
    return created;
  }

  async updatePipelineStage(actor: CrmActor, id: string, data: any) {
    await assertWorkspaceStage(actor.workspaceId, id);
    const patch: Record<string, any> = {};
    for (const key of ["name", "color", "isWon", "isLost", "isActive", "position"]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    try {
      await db
        .update(pipelineStages)
        .set(patch)
        .where(
          and(
            eq(pipelineStages.workspaceId, actor.workspaceId),
            eq(pipelineStages.id, id),
          ),
        );
    } catch (err: any) {
      const code = err?.code || err?.cause?.code;
      if (code === "ER_DUP_ENTRY") {
        throw new AppError(
          "A pipeline stage with this name already exists.",
          409,
          "STAGE_DUPLICATE",
        );
      }
      throw err;
    }
    return assertWorkspaceStage(actor.workspaceId, id);
  }

  async reorderPipelineStages(actor: CrmActor, stageIds: string[]) {
    const existing = await this.listPipelineStages(actor.workspaceId);
    const validIds = new Set(existing.map((s) => s.id));
    for (const sid of stageIds) {
      if (!validIds.has(sid)) {
        throw new AppError("Pipeline stage not found.", 404, "STAGE_NOT_FOUND");
      }
    }
    await db.transaction(async (tx) => {
      for (let i = 0; i < stageIds.length; i++) {
        await tx
          .update(pipelineStages)
          .set({ position: i })
          .where(
            and(
              eq(pipelineStages.workspaceId, actor.workspaceId),
              eq(pipelineStages.id, stageIds[i]),
            ),
          );
      }
    });
    return this.listPipelineStages(actor.workspaceId);
  }

  async deletePipelineStage(actor: CrmActor, id: string) {
    await assertWorkspaceStage(actor.workspaceId, id);
    const [{ dealCount }] = await db
      .select({ dealCount: count() })
      .from(deals)
      .where(
        and(eq(deals.workspaceId, actor.workspaceId), eq(deals.stageId, id)),
      );
    if (Number(dealCount ?? 0) > 0) {
      throw new AppError(
        "Cannot delete a stage that contains deals. Move those deals first.",
        409,
        "STAGE_HAS_DEALS",
      );
    }
    await db
      .delete(pipelineStages)
      .where(
        and(
          eq(pipelineStages.workspaceId, actor.workspaceId),
          eq(pipelineStages.id, id),
        ),
      );
  }

  // ==================== DEALS ====================
  async listDeals(
    actor: CrmActor,
    query: {
      search?: string;
      stageId?: string;
      status?: string;
      companyId?: string;
      ownerId?: string;
    },
  ) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const conditions: SQL[] = [eq(deals.workspaceId, actor.workspaceId)];

    const scopeCond = scopeConditionForOwner(deals.ownerId, ownerIds);
    if (scopeCond) conditions.push(scopeCond);

    if (query.stageId && query.stageId !== "ALL") {
      conditions.push(eq(deals.stageId, query.stageId));
    }
    if (query.status && query.status !== "ALL") {
      conditions.push(eq(deals.status, query.status as any));
    }
    if (query.companyId && query.companyId !== "ALL") {
      conditions.push(eq(deals.companyId, query.companyId));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      if (ownerIds !== null && !ownerIds.includes(query.ownerId)) {
        return [];
      }
      conditions.push(eq(deals.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const pattern = `%${escapeLike(query.search.trim())}%`;
      conditions.push(
        or(like(deals.title, pattern), like(deals.service, pattern))!,
      );
    }

    const rows = await db
      .select()
      .from(deals)
      .where(and(...conditions))
      .orderBy(asc(deals.position), desc(deals.updatedAt));

    const userMap = await fetchUserMap(rows.map((r) => r.ownerId));
    const companyMap = await fetchCompanyMap(
      actor.workspaceId,
      rows.map((r) => r.companyId),
    );
    const contactMap = await fetchContactMap(
      actor.workspaceId,
      rows.map((r) => r.primaryContactId),
    );

    return rows.map((r) => ({
      ...r,
      owner: r.ownerId ? userMap.get(r.ownerId) ?? null : null,
      company: r.companyId ? companyMap.get(r.companyId) ?? null : null,
      primaryContact: r.primaryContactId
        ? contactMap.get(r.primaryContactId) ?? null
        : null,
    }));
  }

  async getDealById(actor: CrmActor, id: string) {
    const { ownerIds } = await getAllowedOwnerIds(actor);
    const [row] = await db
      .select()
      .from(deals)
      .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, id)))
      .limit(1);
    if (!row || !isOwnerInScope(row.ownerId, ownerIds)) {
      throw new AppError("Deal not found.", 404, "DEAL_NOT_FOUND");
    }

    const stage = await assertWorkspaceStage(actor.workspaceId, row.stageId);
    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    const companyMap = await fetchCompanyMap(actor.workspaceId, [row.companyId]);
    const contactMap = await fetchContactMap(actor.workspaceId, [
      row.primaryContactId,
    ]);

    return {
      ...row,
      stage,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
      company: row.companyId ? companyMap.get(row.companyId) ?? null : null,
      primaryContact: row.primaryContactId
        ? contactMap.get(row.primaryContactId) ?? null
        : null,
    };
  }

  async createDeal(actor: CrmActor, data: any) {
    const stage = await assertWorkspaceStage(actor.workspaceId, data.stageId);
    await assertOwnerInActorScope(actor, data.ownerId);
    await assertWorkspaceCompany(actor.workspaceId, data.companyId);
    await assertWorkspaceContact(actor.workspaceId, data.primaryContactId);

    const [{ maxPos }] = await db
      .select({
        maxPos: sql<number>`COALESCE(MAX(${deals.position}), -1)`,
      })
      .from(deals)
      .where(
        and(
          eq(deals.workspaceId, actor.workspaceId),
          eq(deals.stageId, stage.id),
        ),
      );

    const id = uuidv4();
    await db.insert(deals).values({
      id,
      workspaceId: actor.workspaceId,
      companyId: data.companyId ?? null,
      primaryContactId: data.primaryContactId ?? null,
      stageId: stage.id,
      title: data.title,
      service: data.service ?? null,
      value: toDecimalString(data.value ?? 0) ?? "0.00",
      currency: data.currency || "INR",
      expectedCloseDate: data.expectedCloseDate ?? null,
      status: deriveStatusForStage(stage, data.status),
      lostReason: data.lostReason ?? null,
      position: Number(maxPos ?? -1) + 1,
      ownerId: data.ownerId ?? actor.id,
      createdById: actor.id,
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Created deal "${data.title}"`,
      entityType: "deal",
      entityId: id,
      ipAddress: actor.ipAddress,
    });

    return this.getDealById(actor, id);
  }

  async updateDeal(actor: CrmActor, id: string, data: any) {
    const existing = await this.getDealById(actor, id);
    if (data.ownerId !== undefined) {
      await assertOwnerInActorScope(actor, data.ownerId);
    }
    if (data.companyId !== undefined) {
      await assertWorkspaceCompany(actor.workspaceId, data.companyId);
    }
    if (data.primaryContactId !== undefined) {
      await assertWorkspaceContact(actor.workspaceId, data.primaryContactId);
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "title",
      "service",
      "companyId",
      "primaryContactId",
      "currency",
      "expectedCloseDate",
      "lostReason",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.value !== undefined) {
      patch.value = toDecimalString(data.value) ?? "0.00";
    }
    if (data.stageId !== undefined) {
      const targetStage = await assertWorkspaceStage(
        actor.workspaceId,
        data.stageId,
      );
      patch.stageId = targetStage.id;
      patch.status = deriveStatusForStage(targetStage, data.status);
    } else if (data.status !== undefined) {
      patch.status = data.status;
    }

    await db
      .update(deals)
      .set(patch)
      .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, id)));

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Update",
      actionTitle: `Updated deal "${patch.title ?? existing.title}"`,
      entityType: "deal",
      entityId: id,
      details: { fields: Object.keys(patch) },
      ipAddress: actor.ipAddress,
    });

    return this.getDealById(actor, id);
  }

  async moveDeal(
    actor: CrmActor,
    id: string,
    data: { stageId: string; position: number; lostReason?: string | null },
  ) {
    const existing = await this.getDealById(actor, id);
    const targetStage = await assertWorkspaceStage(
      actor.workspaceId,
      data.stageId,
    );
    const nextStatus = deriveStatusForStage(targetStage);
    const stageChanged = existing.stageId !== targetStage.id;

    await db
      .update(deals)
      .set({
        stageId: targetStage.id,
        position: data.position,
        status: nextStatus,
        ...(data.lostReason !== undefined ? { lostReason: data.lostReason } : {}),
      })
      .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, id)));

    if (stageChanged) {
      await db.insert(crmActivities).values({
        id: uuidv4(),
        workspaceId: actor.workspaceId,
        entityType: "DEAL",
        entityId: id,
        type: "STATUS_CHANGE",
        subject: "Stage changed",
        body: `Moved from "${existing.stage.name}" to "${targetStage.name}".`,
        visibility: "INTERNAL",
        createdById: actor.id,
      });

      await activityService.logActivity({
        userId: actor.id,
        workspaceId: actor.workspaceId,
        action: "Status",
        actionTitle: `Moved deal "${existing.title}" to "${targetStage.name}"`,
        entityType: "deal",
        entityId: id,
        ipAddress: actor.ipAddress,
      });
    }

    return this.getDealById(actor, id);
  }

  async deleteDeal(actor: CrmActor, id: string) {
    const existing = await this.getDealById(actor, id);
    await db.transaction(async (tx) => {
      await tx
        .delete(crmActivities)
        .where(
          and(
            eq(crmActivities.workspaceId, actor.workspaceId),
            eq(crmActivities.entityType, "DEAL"),
            eq(crmActivities.entityId, id),
          ),
        );
      await tx
        .delete(deals)
        .where(and(eq(deals.workspaceId, actor.workspaceId), eq(deals.id, id)));
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Delete",
      actionTitle: `Deleted deal "${existing.title}"`,
      entityType: "deal",
      entityId: id,
      ipAddress: actor.ipAddress,
    });
  }

  // ==================== FOLLOW-UPS (REUSING TASKS) ====================
  async listFollowUps(
    actor: CrmActor,
    entityType: CrmActivityEntityType,
    entityId: string,
  ) {
    await assertEntityInScope(actor, entityType, entityId);
    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        description: tasks.description,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        assigneeId: tasks.assigneeId,
        createdById: tasks.createdById,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.workspaceId, actor.workspaceId),
          eq(tasks.crmEntityType, entityType),
          eq(tasks.crmEntityId, entityId),
        ),
      )
      .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));

    const userMap = await fetchUserMap(rows.map((r) => r.assigneeId));
    return rows.map((r) => ({
      ...r,
      assignee: r.assigneeId ? userMap.get(r.assigneeId) ?? null : null,
    }));
  }

  async createFollowUp(actor: CrmActor, data: any) {
    const target = await assertEntityInScope(
      actor,
      data.entityType,
      data.entityId,
    );
    const assigneeId = data.assigneeId || target.ownerId || actor.id;
    await assertOwnerInActorScope(actor, assigneeId);

    const parsedDue = data.dueDate ? new Date(data.dueDate) : null;
    if (parsedDue && Number.isNaN(parsedDue.getTime())) {
      throw new AppError("Invalid due date.", 400, "INVALID_DUE_DATE");
    }

    const id = uuidv4();
    await db.transaction(async (tx) => {
      await tx.insert(tasks).values({
        id,
        title: data.title,
        description: data.description ?? null,
        status: "TODO",
        priority: data.priority ?? "MEDIUM",
        dueDate: parsedDue,
        workspaceId: actor.workspaceId,
        teamId: actor.teamId ?? null,
        assigneeId,
        createdById: actor.id,
        crmEntityType: data.entityType,
        crmEntityId: data.entityId,
        companyId: target.companyId ?? null,
        isClientVisible: false,
      });
      await tx.insert(taskAssignees).values({
        id: uuidv4(),
        taskId: id,
        userId: assigneeId,
      });
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Scheduled follow-up "${data.title}" on ${String(data.entityType).toLowerCase()} "${target.label}"`,
      entityType: "task",
      entityId: id,
      ipAddress: actor.ipAddress,
    });

    const userMap = await fetchUserMap([assigneeId]);
    return {
      id,
      title: data.title,
      description: data.description ?? null,
      status: "TODO",
      priority: data.priority ?? "MEDIUM",
      dueDate: parsedDue,
      assigneeId,
      assignee: userMap.get(assigneeId) ?? null,
      crmEntityType: data.entityType,
      crmEntityId: data.entityId,
    };
  }

  // ==================== ACTIVITIES / NOTES TIMELINE ====================
  async listActivities(
    actor: CrmActor,
    entityType: CrmActivityEntityType,
    entityId: string,
    typeFilter?: string,
  ) {
    await assertEntityInScope(actor, entityType, entityId);
    const conds: SQL[] = [
      eq(crmActivities.workspaceId, actor.workspaceId),
      eq(crmActivities.entityType, entityType),
      eq(crmActivities.entityId, entityId),
    ];
    if (typeFilter && ["NOTE", "CALL", "EMAIL", "MEETING", "STATUS_CHANGE"].includes(typeFilter.toUpperCase())) {
      conds.push(eq(crmActivities.type, typeFilter.toUpperCase() as any));
    }
    const rows = await db
      .select()
      .from(crmActivities)
      .where(and(...conds))
      .orderBy(desc(crmActivities.occurredAt), desc(crmActivities.createdAt));

    const userMap = await fetchUserMap(rows.map((r) => r.createdById));
    return rows.map((r) => ({
      ...r,
      createdBy: r.createdById ? userMap.get(r.createdById) ?? null : null,
    }));
  }

  async createActivity(actor: CrmActor, data: any) {
    const target = await assertEntityInScope(
      actor,
      data.entityType,
      data.entityId,
    );
    const id = uuidv4();
    await db.insert(crmActivities).values({
      id,
      workspaceId: actor.workspaceId,
      entityType: data.entityType,
      entityId: data.entityId,
      type: data.type ?? "NOTE",
      subject: data.subject ?? null,
      body: data.body,
      visibility: data.visibility ?? "INTERNAL",
      createdById: actor.id,
      occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date(),
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Added ${String(data.type ?? "NOTE").toLowerCase()} on ${String(data.entityType).toLowerCase()} "${target.label}"`,
      entityType: String(data.entityType).toLowerCase(),
      entityId: data.entityId,
      ipAddress: actor.ipAddress,
    });

    const [created] = await db
      .select()
      .from(crmActivities)
      .where(eq(crmActivities.id, id))
      .limit(1);
    const userMap = await fetchUserMap([actor.id]);
    return { ...created, createdBy: userMap.get(actor.id) ?? null };
  }

  async getActivityById(actor: CrmActor, id: string) {
    const [row] = await db
      .select()
      .from(crmActivities)
      .where(
        and(
          eq(crmActivities.workspaceId, actor.workspaceId),
          eq(crmActivities.id, id),
        ),
      )
      .limit(1);
    if (!row) {
      throw new AppError("Note not found.", 404, "ACTIVITY_NOT_FOUND");
    }
    await assertEntityInScope(
      actor,
      row.entityType as CrmActivityEntityType,
      row.entityId,
    );
    return row;
  }

  async updateActivity(actor: CrmActor, id: string, data: any) {
    await this.getActivityById(actor, id);
    const patch: Record<string, any> = {};
    if (data.type !== undefined) patch.type = data.type;
    if (data.subject !== undefined) patch.subject = data.subject;
    if (data.body !== undefined) patch.body = data.body;
    if (data.visibility !== undefined) patch.visibility = data.visibility;
    if (data.occurredAt !== undefined) {
      patch.occurredAt = new Date(data.occurredAt);
    }

    await db
      .update(crmActivities)
      .set(patch)
      .where(
        and(
          eq(crmActivities.workspaceId, actor.workspaceId),
          eq(crmActivities.id, id),
        ),
      );

    const updated = await this.getActivityById(actor, id);
    const userMap = await fetchUserMap([updated.createdById]);
    return {
      ...updated,
      createdBy: updated.createdById
        ? userMap.get(updated.createdById) ?? null
        : null,
    };
  }

  async deleteActivity(actor: CrmActor, id: string) {
    const existing = await this.getActivityById(actor, id);
    await db
      .delete(crmActivities)
      .where(
        and(
          eq(crmActivities.workspaceId, actor.workspaceId),
          eq(crmActivities.id, id),
        ),
      );

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Delete",
      actionTitle: `Deleted ${String(existing.type).toLowerCase()} on ${String(existing.entityType).toLowerCase()}`,
      entityType: String(existing.entityType).toLowerCase(),
      entityId: existing.entityId,
      ipAddress: actor.ipAddress,
    });
  }
}

export const crmService = new CrmService();
