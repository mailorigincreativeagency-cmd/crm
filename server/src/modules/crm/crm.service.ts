import { v4 as uuidv4 } from "uuid";
import { and, count, desc, eq, inArray, like, or, type SQL } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  companies,
  contacts,
  crmActivities,
  leads,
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

export type CrmActivityEntityType = "LEAD" | "COMPANY" | "CONTACT";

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
) {
  if (!companyId) return;
  const [row] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(
      and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)),
    )
    .limit(1);
  if (!row) {
    throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
  }
}

async function fetchUserMap(ids: Array<string | null | undefined>) {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) return new Map<string, { id: string; name: string; avatar: string | null }>();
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

async function assertEntityExists(
  workspaceId: string,
  entityType: CrmActivityEntityType,
  entityId: string,
) {
  if (entityType === "LEAD") {
    const [row] = await db
      .select({ id: leads.id, label: leads.fullName })
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), eq(leads.id, entityId)))
      .limit(1);
    if (!row) throw new AppError("Lead not found.", 404, "LEAD_NOT_FOUND");
    return row;
  }
  if (entityType === "COMPANY") {
    const [row] = await db
      .select({ id: companies.id, label: companies.name })
      .from(companies)
      .where(
        and(eq(companies.workspaceId, workspaceId), eq(companies.id, entityId)),
      )
      .limit(1);
    if (!row) {
      throw new AppError("Company not found.", 404, "COMPANY_NOT_FOUND");
    }
    return row;
  }
  const [row] = await db
    .select({
      id: contacts.id,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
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
  };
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
      "source",
      "status",
      "notes",
      "ownerId",
    ]) {
      if (data[key] !== undefined) patch[key] = data[key];
    }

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

    // Block deleting any company linked to client users (also enforced by FK ON DELETE RESTRICT)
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
