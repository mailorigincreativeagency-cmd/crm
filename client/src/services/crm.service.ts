import apiClient from "@/api/client";

export type LeadSource =
  | "WEBSITE"
  | "REFERRAL"
  | "OUTBOUND"
  | "SOCIAL"
  | "OTHER";

export type LeadStatus =
  | "NEW"
  | "CONTACTED"
  | "QUALIFIED"
  | "UNQUALIFIED"
  | "CONVERTED";

export type CompanyStatus = "PROSPECT" | "ACTIVE" | "INACTIVE";

export type CrmActivityEntityType = "LEAD" | "COMPANY" | "CONTACT";
export type CrmActivityType =
  | "NOTE"
  | "CALL"
  | "EMAIL"
  | "MEETING"
  | "STATUS_CHANGE";
export type CrmVisibility = "INTERNAL" | "CLIENT";

export interface CrmUserRef {
  id: string;
  name: string;
  email?: string;
  avatar: string | null;
}

export interface CrmCompanyRef {
  id: string;
  name: string;
}

export interface Lead {
  id: string;
  workspaceId: string;
  fullName: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  status: LeadStatus;
  notes: string | null;
  ownerId: string | null;
  owner: CrmUserRef | null;
  createdBy?: CrmUserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface Contact {
  id: string;
  workspaceId: string;
  companyId: string | null;
  company?: CrmCompanyRef | null;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  isPrimary: boolean;
  isClientVisible: boolean;
  ownerId: string | null;
  owner?: CrmUserRef | null;
  createdBy?: CrmUserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface Company {
  id: string;
  workspaceId: string;
  name: string;
  industry: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  status: CompanyStatus;
  ownerId: string | null;
  owner: CrmUserRef | null;
  createdBy?: CrmUserRef | null;
  contactCount: number;
  clientUserCount: number;
  contacts?: Contact[];
  createdAt: string;
  updatedAt: string;
}

export interface CrmActivity {
  id: string;
  workspaceId: string;
  entityType: CrmActivityEntityType;
  entityId: string;
  type: CrmActivityType;
  subject: string | null;
  body: string | null;
  visibility: CrmVisibility;
  createdById: string | null;
  createdBy: CrmUserRef | null;
  occurredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function getApiErrorMessage(err: any, fallback = "Something went wrong"): string {
  const raw = err?.response?.data?.error;
  if (typeof raw === "string" && raw.trim()) return raw;
  if (raw && typeof raw.message === "string" && raw.message.trim()) {
    return raw.message;
  }
  if (typeof err?.response?.data?.message === "string") {
    return err.response.data.message;
  }
  return err?.message || fallback;
}

export const crmService = {
  async listOwners(): Promise<CrmUserRef[]> {
    const res = await apiClient.get("/crm/owners");
    return res.data?.data ?? [];
  },

  // Leads
  async listLeads(params: {
    search?: string;
    status?: string;
    source?: string;
    ownerId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<Lead>> {
    const res = await apiClient.get("/crm/leads", { params });
    return {
      items: res.data?.items ?? [],
      total: res.data?.total ?? 0,
      page: res.data?.page ?? 1,
      pageSize: res.data?.pageSize ?? 25,
    };
  },
  async getLead(id: string): Promise<Lead> {
    const res = await apiClient.get(`/crm/leads/${encodeURIComponent(id)}`);
    return res.data.data;
  },
  async createLead(payload: Partial<Lead>): Promise<Lead> {
    const res = await apiClient.post("/crm/leads", payload);
    return res.data.data;
  },
  async updateLead(id: string, payload: Partial<Lead>): Promise<Lead> {
    const res = await apiClient.put(`/crm/leads/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async deleteLead(id: string): Promise<void> {
    await apiClient.delete(`/crm/leads/${encodeURIComponent(id)}`);
  },

  // Companies
  async listCompanies(params: {
    search?: string;
    status?: string;
    ownerId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<Company>> {
    const res = await apiClient.get("/crm/companies", { params });
    return {
      items: res.data?.items ?? [],
      total: res.data?.total ?? 0,
      page: res.data?.page ?? 1,
      pageSize: res.data?.pageSize ?? 25,
    };
  },
  async getCompany(id: string): Promise<Company> {
    const res = await apiClient.get(`/crm/companies/${encodeURIComponent(id)}`);
    return res.data.data;
  },
  async createCompany(payload: Partial<Company>): Promise<Company> {
    const res = await apiClient.post("/crm/companies", payload);
    return res.data.data;
  },
  async updateCompany(id: string, payload: Partial<Company>): Promise<Company> {
    const res = await apiClient.put(`/crm/companies/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async deleteCompany(id: string): Promise<void> {
    await apiClient.delete(`/crm/companies/${encodeURIComponent(id)}`);
  },

  // Contacts
  async listContacts(params: {
    search?: string;
    companyId?: string;
    ownerId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<Contact>> {
    const res = await apiClient.get("/crm/contacts", { params });
    return {
      items: res.data?.items ?? [],
      total: res.data?.total ?? 0,
      page: res.data?.page ?? 1,
      pageSize: res.data?.pageSize ?? 25,
    };
  },
  async getContact(id: string): Promise<Contact> {
    const res = await apiClient.get(`/crm/contacts/${encodeURIComponent(id)}`);
    return res.data.data;
  },
  async createContact(payload: Partial<Contact>): Promise<Contact> {
    const res = await apiClient.post("/crm/contacts", payload);
    return res.data.data;
  },
  async updateContact(id: string, payload: Partial<Contact>): Promise<Contact> {
    const res = await apiClient.put(`/crm/contacts/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async deleteContact(id: string): Promise<void> {
    await apiClient.delete(`/crm/contacts/${encodeURIComponent(id)}`);
  },

  // Activities / Notes
  async listActivities(
    entityType: CrmActivityEntityType,
    entityId: string,
  ): Promise<CrmActivity[]> {
    const res = await apiClient.get("/crm/activities", {
      params: { entityType, entityId },
    });
    return res.data?.data ?? [];
  },
  async createActivity(payload: {
    entityType: CrmActivityEntityType;
    entityId: string;
    type: CrmActivityType;
    subject?: string | null;
    body: string;
    visibility: CrmVisibility;
  }): Promise<CrmActivity> {
    const res = await apiClient.post("/crm/activities", payload);
    return res.data.data;
  },
  async updateActivity(
    id: string,
    payload: Partial<{
      type: CrmActivityType;
      subject: string | null;
      body: string;
      visibility: CrmVisibility;
    }>,
  ): Promise<CrmActivity> {
    const res = await apiClient.put(`/crm/activities/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async deleteActivity(id: string): Promise<void> {
    await apiClient.delete(`/crm/activities/${encodeURIComponent(id)}`);
  },
};
