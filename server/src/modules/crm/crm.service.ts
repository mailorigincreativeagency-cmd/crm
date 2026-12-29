import { v4 as uuidv4 } from "uuid";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  companies,
  contacts,
  crmActivities,
  deals,
  leads,
  pipelineStages,
  taskAssignees,
  tasks,
  users,
  workspaceMembers,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";

const activityService = new ActivityService();

export type CrmActor = {
  id: string;
  workspaceId: string;
  ipAddress?: string;
};

export type CrmActivityEntityType = "LEAD" | "COMPANY" | "CONTACT" | "DEAL";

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

async function assertEntityExists(
  workspaceId: string,
  entityType: CrmActivityEntityType,
  entityId: string,
) {
  if (entityType === "LEAD") {
    const [row] = await db
      .select({
        id: leads.id,
        label: leads.fullName,
        ownerId: leads.ownerId,
        companyId: leads.convertedCompanyId,
      })
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, entityId)))
      .limit(1);
    if (!row) throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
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
        and(eq(companies.workspaceId, workspaceId), eq(companies.id, entityId)),
      )
      .limit(1);
    if (!row) {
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
      .where(and(eq(deals.workspaceId, workspaceId), eq(deals.id, entityId)))
      .limit(1);
    if (!row) throw new AppError("Deal not found.", 404, "DEAL_NOT_FOUND");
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
      and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, entityId)),
    )
    .limit(1);
  if (!row) {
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

export class CrmService {
  // ==================== OWNERS ====================
  async listOwners(workspaceId: string) {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.userType, "INTERNAL"),
          eq(users.isActive, "Active"),
        ),
      );
    return rows;
  }

  // ==================== LEADS ====================
  async listLeads(
    workspaceId: string,
    query: {
      search?: string;
      status?: string;
      source?: string;
      ownerId?: string;
      page?: unknown;
      pageSize?: unknown;
    },
  ) {
    const { page, pageSize, offset } = clampPagination(
      query.page,
      query.pageSize,
    );
    const conditions: SQL[] = [eq(leads.workspaceId, workspaceId)];

    if (query.status && query.status !== "ALL") {
      conditions.push(eq(leads.status, query.status as any));
    }
    if (query.source && query.source !== "ALL") {
      conditions.push(eq(leads.source, query.source as any));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      conditions.push(eq(leads.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const pattern = `%${escapeLike(query.search.trim())}%`;
      conditions.push(
        or(
          like(leads.fullName, pattern),
          like(leads.companyName, pattern),
          like(leads.email, pattern),
          like(leads.phone, pattern),
          like(leads.city, pattern),
          like(leads.service, pattern),
        )!,
      );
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
      .orderBy(desc(leads.createdAt))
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

  async getLeadById(workspaceId: string, id: string) {
    const [row] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, id)))
      .limit(1);
    if (!row) throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    return {
      ...row,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
    };
  }

  async createLead(actor: CrmActor, data: any) {
    await assertWorkspaceMember(actor.workspaceId, data.ownerId);
    const id = uuidv4();
    await db.insert(leads).values({
      id,
      workspaceId: actor.workspaceId,
      fullName: data.fullName,
      companyName: data.companyName ?? null,
      email: data.email ?? null,
      phone: data.phone ?? null,
      city: data.city ?? null,
      service: data.service ?? null,
      budget: toDecimalString(data.budget),
      source: data.source ?? "OTHER",
      status: data.status ?? "NEW",
      notes: data.notes ?? null,
      ownerId: data.ownerId ?? actor.id,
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

    return this.getLeadById(actor.workspaceId, id);
  }

  async updateLead(actor: CrmActor, id: string, data: any) {
    const existing = await this.getLeadById(actor.workspaceId, id);
    if (data.ownerId !== undefined) {
      await assertWorkspaceMember(actor.workspaceId, data.ownerId);
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "fullName",
      "companyName",
      "email",
      "phone",
      "city",
      "service",
      "source",
      "status",
      "notes",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.budget !== undefined) patch.budget = toDecimalString(data.budget);

    await db
      .update(leads)
      .set(patch)
      .where(and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, id)));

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

    return this.getLeadById(actor.workspaceId, id);
  }

  async deleteLead(actor: CrmActor, id: string) {
    const existing = await this.getLeadById(actor.workspaceId, id);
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
    const lead = await this.getLeadById(actor.workspaceId, id);
    if (lead.status === "CONVERTED" || lead.convertedAt) {
      throw new AppError(
        "This lead has already been converted.",
        409,
        "LEAD_ALREADY_CONVERTED",
      );
    }

    const result = await db.transaction(async (tx) => {
      let companyId: string | null = null;
      let contactId: string | null = null;
      let dealId: string | null = null;

      // 1. Company (link existing or create new)
      if (data.existingCompanyId) {
        const comp = await assertWorkspaceCompany(
          actor.workspaceId,
          data.existingCompanyId,
          tx,
        );
        companyId = comp!.id;
      } else if (data.createCompany) {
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
          city: lead.city ?? null,
          phone: lead.phone ?? null,
          email: lead.email ?? null,
          status: "PROSPECT",
          ownerId: lead.ownerId ?? actor.id,
          createdById: actor.id,
        });
      }

      // 2. Contact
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
          phone: lead.phone ?? null,
          city: lead.city ?? null,
          isPrimary: Boolean(companyId),
          isClientVisible: false,
          ownerId: lead.ownerId ?? actor.id,
          createdById: actor.id,
        });
      }

      // 3. Deal (optional)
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
          toDecimalString(data.dealValue ?? lead.budget ?? 0) ?? "0.00";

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
          expectedCloseDate: data.expectedCloseDate ?? null,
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
      lead: await this.getLeadById(actor.workspaceId, id),
      ...result,
    };
  }

  // ==================== COMPANIES ====================
  async listCompanies(
    workspaceId: string,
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
    const conditions: SQL[] = [eq(companies.workspaceId, workspaceId)];

    if (query.status && query.status !== "ALL") {
      conditions.push(eq(companies.status, query.status as any));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      conditions.push(eq(companies.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const pattern = `%${escapeLike(query.search.trim())}%`;
      conditions.push(
        or(
          like(companies.name, pattern),
          like(companies.industry, pattern),
          like(companies.gstNumber, pattern),
          like(companies.city, pattern),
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
            eq(contacts.workspaceId, workspaceId),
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

  async getCompanyById(workspaceId: string, id: string) {
    const [row] = await db
      .select()
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, id)))
      .limit(1);
    if (!row) {
      throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
    }

    const companyContacts = await db
      .select()
      .from(contacts)
      .where(
        and(eq(contacts.workspaceId, workspaceId), eq(contacts.companyId, id)),
      )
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
    await assertWorkspaceMember(actor.workspaceId, data.ownerId);
    const id = uuidv4();
    await db.insert(companies).values({
      id,
      workspaceId: actor.workspaceId,
      name: data.name,
      industry: data.industry ?? null,
      gstNumber: data.gstNumber ?? null,
      city: data.city ?? null,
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

    return this.getCompanyById(actor.workspaceId, id);
  }

  async updateCompany(actor: CrmActor, id: string, data: any) {
    const existing = await this.getCompanyById(actor.workspaceId, id);
    if (data.ownerId !== undefined) {
      await assertWorkspaceMember(actor.workspaceId, data.ownerId);
    }

    const patch: Record<string, any> = {};
    for (const key of [
      "name",
      "industry",
      "gstNumber",
      "city",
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

    return this.getCompanyById(actor.workspaceId, id);
  }

  async deleteCompany(actor: CrmActor, id: string) {
    const existing = await this.getCompanyById(actor.workspaceId, id);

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
    workspaceId: string,
    query: {
      search?: string;
      companyId?: string;
      ownerId?: string;
      page?: unknown;
      pageSize?: unknown;
    },
  ) {
    const { page, pageSize, offset } = clampPagination(
      query.page,
      query.pageSize,
    );
    const conditions: SQL[] = [eq(contacts.workspaceId, workspaceId)];

    if (query.companyId && query.companyId !== "ALL") {
      conditions.push(eq(contacts.companyId, query.companyId));
    }
    if (query.ownerId && query.ownerId !== "ALL") {
      conditions.push(eq(contacts.ownerId, query.ownerId));
    }
    if (query.search && query.search.trim()) {
      const pattern = `%${escapeLike(query.search.trim())}%`;
      conditions.push(
        or(
          like(contacts.firstName, pattern),
          like(contacts.lastName, pattern),
          like(contacts.email, pattern),
          like(contacts.phone, pattern),
          like(contacts.city, pattern),
          like(contacts.jobTitle, pattern),
        )!,
      );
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
      workspaceId,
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

  async getContactById(workspaceId: string, id: string) {
    const [row] = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, id)))
      .limit(1);
    if (!row) {
      throw new AppError("Contact not found.", 404, "CONTACT_NOT_FOUND");
    }

    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    const companyMap = await fetchCompanyMap(workspaceId, [row.companyId]);

    return {
      ...row,
      owner: row.ownerId ? userMap.get(row.ownerId) ?? null : null,
      createdBy: row.createdById ? userMap.get(row.createdById) ?? null : null,
      company: row.companyId ? companyMap.get(row.companyId) ?? null : null,
    };
  }

  async createContact(actor: CrmActor, data: any) {
    await assertWorkspaceMember(actor.workspaceId, data.ownerId);
    await assertWorkspaceCompany(actor.workspaceId, data.companyId);

    const id = uuidv4();
    await db.insert(contacts).values({
      id,
      workspaceId: actor.workspaceId,
      companyId: data.companyId ?? null,
      firstName: data.firstName,
      lastName: data.lastName ?? null,
      email: data.email ?? null,
      phone: data.phone ?? null,
      city: data.city ?? null,
      jobTitle: data.jobTitle ?? null,
      isPrimary: Boolean(data.isPrimary),
      isClientVisible: Boolean(data.isClientVisible),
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

    return this.getContactById(actor.workspaceId, id);
  }

  async updateContact(actor: CrmActor, id: string, data: any) {
    const existing = await this.getContactById(actor.workspaceId, id);
    if (data.ownerId !== undefined) {
      await assertWorkspaceMember(actor.workspaceId, data.ownerId);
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
      "jobTitle",
      "isPrimary",
      "isClientVisible",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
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

    return this.getContactById(actor.workspaceId, id);
  }

  async deleteContact(actor: CrmActor, id: string) {
    const existing = await this.getContactById(actor.workspaceId, id);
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
    workspaceId: string,
    query: {
      search?: string;
      stageId?: string;
      status?: string;
      companyId?: string;
      ownerId?: string;
    },
  ) {
    const conditions: SQL[] = [eq(deals.workspaceId, workspaceId)];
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
      workspaceId,
      rows.map((r) => r.companyId),
    );
    const contactMap = await fetchContactMap(
      workspaceId,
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

  async getDealById(workspaceId: string, id: string) {
    const [row] = await db
      .select()
      .from(deals)
      .where(and(eq(deals.workspaceId, workspaceId), eq(deals.id, id)))
      .limit(1);
    if (!row) throw new AppError("Deal not found.", 404, "DEAL_NOT_FOUND");

    const stage = await assertWorkspaceStage(workspaceId, row.stageId);
    const userMap = await fetchUserMap([row.ownerId, row.createdById]);
    const companyMap = await fetchCompanyMap(workspaceId, [row.companyId]);
    const contactMap = await fetchContactMap(workspaceId, [row.primaryContactId]);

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
    await assertWorkspaceMember(actor.workspaceId, data.ownerId);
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

    return this.getDealById(actor.workspaceId, id);
  }

  async updateDeal(actor: CrmActor, id: string, data: any) {
    const existing = await this.getDealById(actor.workspaceId, id);
    if (data.ownerId !== undefined) {
      await assertWorkspaceMember(actor.workspaceId, data.ownerId);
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

    return this.getDealById(actor.workspaceId, id);
  }

  async moveDeal(
    actor: CrmActor,
    id: string,
    data: { stageId: string; position: number; lostReason?: string | null },
  ) {
    const existing = await this.getDealById(actor.workspaceId, id);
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

    return this.getDealById(actor.workspaceId, id);
  }

  async deleteDeal(actor: CrmActor, id: string) {
    const existing = await this.getDealById(actor.workspaceId, id);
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
    workspaceId: string,
    entityType: CrmActivityEntityType,
    entityId: string,
  ) {
    await assertEntityExists(workspaceId, entityType, entityId);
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
          eq(tasks.workspaceId, workspaceId),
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
    const target = await assertEntityExists(
      actor.workspaceId,
      data.entityType,
      data.entityId,
    );
    const assigneeId = data.assigneeId || target.ownerId || actor.id;
    await assertWorkspaceMember(actor.workspaceId, assigneeId);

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
    workspaceId: string,
    entityType: CrmActivityEntityType,
    entityId: string,
  ) {
    await assertEntityExists(workspaceId, entityType, entityId);
    const rows = await db
      .select()
      .from(crmActivities)
      .where(
        and(
          eq(crmActivities.workspaceId, workspaceId),
          eq(crmActivities.entityType, entityType),
          eq(crmActivities.entityId, entityId),
        ),
      )
      .orderBy(desc(crmActivities.occurredAt), desc(crmActivities.createdAt));

    const userMap = await fetchUserMap(rows.map((r) => r.createdById));
    return rows.map((r) => ({
      ...r,
      createdBy: r.createdById ? userMap.get(r.createdById) ?? null : null,
    }));
  }

  async createActivity(actor: CrmActor, data: any) {
    const target = await assertEntityExists(
      actor.workspaceId,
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

  async getActivityById(workspaceId: string, id: string) {
    const [row] = await db
      .select()
      .from(crmActivities)
      .where(
        and(eq(crmActivities.workspaceId, workspaceId), eq(crmActivities.id, id)),
      )
      .limit(1);
    if (!row) {
      throw new AppError("Note not found.", 404, "ACTIVITY_NOT_FOUND");
    }
    return row;
  }

  async updateActivity(actor: CrmActor, id: string, data: any) {
    await this.getActivityById(actor.workspaceId, id);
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

    const updated = await this.getActivityById(actor.workspaceId, id);
    const userMap = await fetchUserMap([updated.createdById]);
    return {
      ...updated,
      createdBy: updated.createdById
        ? userMap.get(updated.createdById) ?? null
        : null,
    };
  }

  async deleteActivity(actor: CrmActor, id: string) {
    const existing = await this.getActivityById(actor.workspaceId, id);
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
