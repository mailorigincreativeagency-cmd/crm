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
export type DealStatus = "OPEN" | "WON" | "LOST";
export type VerticalType = "EDUCATION" | "SALES" | "BPO";
export type ConsentStatus = "UNKNOWN" | "GRANTED" | "WITHDRAWN";
export type ConsentChannel = "CALL" | "WHATSAPP" | "EMAIL" | "ALL";
export type CrmScopeLevel = "ALL" | "TEAM" | "OWN";
export type ImportDuplicateMode = "SKIP" | "UPDATE";

export interface ImportParseResult {
  uploadId: string;
  fileName: string;
  fileType: "CSV" | "XLSX";
  totalRows: number;
  headers: string[];
  suggestedMapping: Record<string, string>;
  sampleRows: string[][];
  mappableFields: string[];
}

export interface ImportPreviewResult {
  totalRows: number;
  validNewCount: number;
  duplicateCount: number;
  errorCount: number;
  duplicateMode: ImportDuplicateMode;
  previewRows: Array<{
    rowNumber: number;
    fullName: string;
    email: string | null;
    phone: string | null;
    city: string | null;
    service: string | null;
    action: "CREATE" | "SKIP" | "UPDATE" | "ERROR";
    reason: string | null;
  }>;
  previewErrors: Array<{
    rowNumber: number;
    fullName: string;
    reason: string;
  }>;
}

export interface ImportConfirmResult {
  logId: string;
  fileName: string;
  fileType: "CSV" | "XLSX";
  duplicateMode: ImportDuplicateMode;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  hasErrorReport: boolean;
  durationMs: number;
}

export interface ImportLogRow {
  id: string;
  fileName: string;
  fileType: "CSV" | "XLSX";
  duplicateMode: ImportDuplicateMode;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  status: "COMPLETED" | "FAILED";
  importedBy: { id: string; name: string } | null;
  createdAt: string;
}

export interface VerticalTerminology {
  leads: string;
  lead: string;
  companies: string;
  company: string;
  contacts: string;
  contact: string;
  deals: string;
  deal: string;
  pipeline: string;
  service: string;
  budget: string;
}

export interface VerticalPreset {
  type: VerticalType;
  label: string;
  description: string;
  terminology: VerticalTerminology;
  defaultStages: Array<{
    name: string;
    color: string;
    isWon: boolean;
    isLost: boolean;
  }>;
  defaultServices: string[];
}

export interface CrmSetupConfig {
  workspaceId: string;
  workspaceName: string;
  verticalType: VerticalType;
  terminology: VerticalTerminology;
  services: string[];
  setupCompletedAt: string | null;
  scopeLevel: CrmScopeLevel;
  presets: Record<VerticalType, VerticalPreset>;
}

export interface ConsentLog {
  id: string;
  entityType: "LEAD" | "CONTACT";
  entityId: string;
  channel: ConsentChannel;
  status: "GRANTED" | "WITHDRAWN";
  purpose: string | null;
  source: string | null;
  proofNote: string | null;
  capturedBy: CrmUserRef | null;
  capturedAt: string;
}

export type CrmActivityEntityType = "LEAD" | "COMPANY" | "CONTACT" | "DEAL";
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

export interface CrmContactRef {
  id: string;
  firstName: string;
  lastName: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface Lead {
  id: string;
  workspaceId: string;
  fullName: string;
  companyName: string | null;
  email: string | null;
  emailNorm?: string | null;
  phone: string | null;
  phoneDigits?: string | null;
  city: string | null;
  service: string | null;
  budget: string | number | null;
  source: LeadSource;
  status: LeadStatus;
  consentStatus?: ConsentStatus;
  dndCall?: boolean;
  dndWhatsapp?: boolean;
  dndEmail?: boolean;
  consentSource?: string | null;
  consentUpdatedAt?: string | null;
  notes: string | null;
  ownerId: string | null;
  owner: CrmUserRef | null;
  createdBy?: CrmUserRef | null;
  convertedCompanyId?: string | null;
  convertedContactId?: string | null;
  convertedDealId?: string | null;
  convertedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConvertLeadPayload {
  createCompany?: boolean;
  existingCompanyId?: string | null;
  companyName?: string | null;
  createContact?: boolean;
  createDeal?: boolean;
  dealTitle?: string | null;
  dealValue?: number | null;
  dealCurrency?: string;
  dealService?: string | null;
  stageId?: string | null;
  expectedCloseDate?: string | null;
}

export interface ConvertLeadResult {
  lead: Lead;
  companyId: string | null;
  contactId: string | null;
  dealId: string | null;
}

export interface Contact {
  id: string;
  workspaceId: string;
  companyId: string | null;
  company?: CrmCompanyRef | null;
  firstName: string;
  lastName: string | null;
  email: string | null;
  emailNorm?: string | null;
  phone: string | null;
  phoneDigits?: string | null;
  city: string | null;
  jobTitle: string | null;
  isPrimary: boolean;
  isClientVisible: boolean;
  consentStatus?: ConsentStatus;
  dndCall?: boolean;
  dndWhatsapp?: boolean;
  dndEmail?: boolean;
  consentSource?: string | null;
  consentUpdatedAt?: string | null;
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
  gstNumber: string | null;
  city: string | null;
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

export interface PipelineStage {
  id: string;
  workspaceId: string;
  name: string;
  position: number;
  color: string | null;
  isWon: boolean;
  isLost: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Deal {
  id: string;
  workspaceId: string;
  companyId: string | null;
  primaryContactId: string | null;
  stageId: string;
  title: string;
  service: string | null;
  value: string | number;
  currency: string;
  expectedCloseDate: string | null;
  status: DealStatus;
  lostReason: string | null;
  position: number;
  ownerId: string | null;
  owner: CrmUserRef | null;
  createdBy?: CrmUserRef | null;
  company?: CrmCompanyRef | null;
  primaryContact?: CrmContactRef | null;
  stage?: PipelineStage;
  createdAt: string;
  updatedAt: string;
}

export interface FollowUpTask {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  dueDate: string | null;
  assigneeId: string | null;
  assignee: CrmUserRef | null;
  createdAt?: string;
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
  // Setup & vertical configuration
  async getSetup(): Promise<CrmSetupConfig> {
    const res = await apiClient.get("/crm/setup");
    return res.data.data;
  },
  async updateSetup(payload: {
    verticalType: VerticalType;
    services?: string[];
    applyDefaultStages?: boolean;
  }): Promise<CrmSetupConfig> {
    const res = await apiClient.put("/crm/setup", payload);
    return res.data.data;
  },

  // Consent & DND logs
  async listConsentLogs(
    entityType: "LEAD" | "CONTACT",
    entityId: string,
  ): Promise<ConsentLog[]> {
    const res = await apiClient.get("/crm/consent", {
      params: { entityType, entityId },
    });
    return res.data?.data ?? [];
  },
  async recordConsent(payload: {
    entityType: "LEAD" | "CONTACT";
    entityId: string;
    channel: ConsentChannel;
    status: "GRANTED" | "WITHDRAWN";
    purpose?: string | null;
    source?: string | null;
    proofNote?: string | null;
  }): Promise<{ entity: Lead | Contact; log: ConsentLog; logs: ConsentLog[] }> {
    const res = await apiClient.post("/crm/consent", payload);
    return res.data.data;
  },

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
  async convertLead(
    id: string,
    payload: ConvertLeadPayload,
  ): Promise<ConvertLeadResult> {
    const res = await apiClient.post(
      `/crm/leads/${encodeURIComponent(id)}/convert`,
      payload,
    );
    return res.data.data;
  },
  async deleteLead(id: string): Promise<void> {
    await apiClient.delete(`/crm/leads/${encodeURIComponent(id)}`);
  },

  // Lead Import (CSV / XLSX)
  async downloadImportTemplate(format: "csv" | "xlsx"): Promise<Blob> {
    const res = await apiClient.get("/crm/leads/import/template", {
      params: { format },
      responseType: "blob",
    });
    return res.data;
  },
  async parseLeadImport(file: File): Promise<ImportParseResult> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await apiClient.post("/crm/leads/import/parse", fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data.data;
  },
  async previewLeadImport(payload: {
    uploadId: string;
    mapping: Record<string, string>;
    duplicateMode: ImportDuplicateMode;
  }): Promise<ImportPreviewResult> {
    const res = await apiClient.post("/crm/leads/import/preview", payload);
    return res.data.data;
  },
  async confirmLeadImport(payload: {
    uploadId: string;
    mapping: Record<string, string>;
    duplicateMode: ImportDuplicateMode;
  }): Promise<ImportConfirmResult> {
    const res = await apiClient.post("/crm/leads/import/confirm", payload);
    return res.data.data;
  },
  async downloadImportErrorReport(logId: string): Promise<Blob> {
    const res = await apiClient.get(
      `/crm/leads/import/error-report/${encodeURIComponent(logId)}`,
      { responseType: "blob" },
    );
    return res.data;
  },
  async listImportLogs(): Promise<ImportLogRow[]> {
    const res = await apiClient.get("/crm/leads/import/logs");
    return res.data?.data ?? [];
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

  // Pipeline Stages
  async listPipelineStages(): Promise<PipelineStage[]> {
    const res = await apiClient.get("/crm/pipeline-stages");
    return res.data?.data ?? [];
  },
  async createPipelineStage(payload: {
    name: string;
    color?: string | null;
    isWon?: boolean;
    isLost?: boolean;
    isActive?: boolean;
    position?: number;
  }): Promise<PipelineStage> {
    const res = await apiClient.post("/crm/pipeline-stages", payload);
    return res.data.data;
  },
  async updatePipelineStage(
    id: string,
    payload: Partial<{
      name: string;
      color: string | null;
      isWon: boolean;
      isLost: boolean;
      isActive: boolean;
      position: number;
    }>,
  ): Promise<PipelineStage> {
    const res = await apiClient.put(
      `/crm/pipeline-stages/${encodeURIComponent(id)}`,
      payload,
    );
    return res.data.data;
  },
  async reorderPipelineStages(stageIds: string[]): Promise<PipelineStage[]> {
    const res = await apiClient.patch("/crm/pipeline-stages/reorder", {
      stageIds,
    });
    return res.data?.data ?? [];
  },
  async deletePipelineStage(id: string): Promise<void> {
    await apiClient.delete(`/crm/pipeline-stages/${encodeURIComponent(id)}`);
  },

  // Deals
  async listDeals(params?: {
    search?: string;
    stageId?: string;
    status?: string;
    companyId?: string;
    ownerId?: string;
  }): Promise<Deal[]> {
    const res = await apiClient.get("/crm/deals", { params });
    return res.data?.data ?? [];
  },
  async getDeal(id: string): Promise<Deal> {
    const res = await apiClient.get(`/crm/deals/${encodeURIComponent(id)}`);
    return res.data.data;
  },
  async createDeal(payload: {
    title: string;
    service?: string | null;
    companyId?: string | null;
    primaryContactId?: string | null;
    stageId: string;
    value?: number;
    currency?: string;
    expectedCloseDate?: string | null;
    status?: DealStatus;
    lostReason?: string | null;
    ownerId?: string | null;
  }): Promise<Deal> {
    const res = await apiClient.post("/crm/deals", payload);
    return res.data.data;
  },
  async updateDeal(
    id: string,
    payload: Partial<{
      title: string;
      service: string | null;
      companyId: string | null;
      primaryContactId: string | null;
      stageId: string;
      value: number;
      currency: string;
      expectedCloseDate: string | null;
      status: DealStatus;
      lostReason: string | null;
      ownerId: string | null;
    }>,
  ): Promise<Deal> {
    const res = await apiClient.put(`/crm/deals/${encodeURIComponent(id)}`, payload);
    return res.data.data;
  },
  async moveDeal(
    id: string,
    payload: { stageId: string; position: number; lostReason?: string | null },
  ): Promise<Deal> {
    const res = await apiClient.patch(
      `/crm/deals/${encodeURIComponent(id)}/move`,
      payload,
    );
    return res.data.data;
  },
  async deleteDeal(id: string): Promise<void> {
    await apiClient.delete(`/crm/deals/${encodeURIComponent(id)}`);
  },

  // Follow-ups (reusing tasks)
  async listFollowUps(
    entityType: CrmActivityEntityType,
    entityId: string,
  ): Promise<FollowUpTask[]> {
    const res = await apiClient.get("/crm/follow-ups", {
      params: { entityType, entityId },
    });
    return res.data?.data ?? [];
  },
  async createFollowUp(payload: {
    entityType: CrmActivityEntityType;
    entityId: string;
    title: string;
    description?: string | null;
    dueDate?: string | null;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    assigneeId?: string | null;
  }): Promise<FollowUpTask> {
    const res = await apiClient.post("/crm/follow-ups", payload);
    return res.data.data;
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
