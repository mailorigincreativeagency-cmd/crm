import { v4 as uuidv4 } from "uuid";
import { parse as parseCsv } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  crmAssignmentLogs,
  crmImportLogs,
  crmImportSessions,
  leads,
  users,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";
import { LEAD_SOURCES } from "./crm.validation";
import { normalizeEmail, normalizePhoneDigits } from "./crm.verticals";
import {
  crmPhase1BService,
  validateCustomFieldValues,
  type CustomFieldRow,
  type LeadStageRow,
} from "./crm-phase1b.service";
import type { CrmActor } from "./crm.service";

const activityService = new ActivityService();

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 10000;
const BATCH_SIZE = 250;
const LOOKUP_CHUNK_SIZE = 500;
const SESSION_TTL_MS = 15 * 60 * 1000;

export type ImportDuplicateMode = "SKIP" | "UPDATE";
export type ImportFileType = "CSV" | "XLSX";

export const MAPPABLE_LEAD_FIELDS = [
  "fullName",
  "companyName",
  "email",
  "phone",
  "city",
  "service",
  "budget",
  "source",
  "status",
  "notes",
] as const;

export type ColumnMapping = Record<string, string | undefined>;

async function pruneExpiredInDb() {
  const now = new Date();
  await db
    .delete(crmImportSessions)
    .where(lt(crmImportSessions.expiresAt, now));
  await db
    .update(crmImportLogs)
    .set({ errorReportCsv: null, errorReportExpiresAt: null })
    .where(lt(crmImportLogs.errorReportExpiresAt, now));
}

/**
 * Neutralize spreadsheet formula injection (CSV/XLSX export defense).
 * Any cell beginning with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.length === 0) return "";
  const trimmedStart = str.replace(/^[ ]+/, "");
  if (
    /^[=+\-@\t\r]/.test(str) ||
    (trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart))
  ) {
    return `'${str}`;
  }
  return str;
}

function csvEscape(value: unknown): string {
  const safe = sanitizeSpreadsheetCell(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function detectFileType(fileName: string): ImportFileType {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) return "CSV";
  if (lower.endsWith(".xlsx")) return "XLSX";
  throw new AppError(
    "Unsupported file type. Upload a .csv or .xlsx file.",
    400,
    "INVALID_FILE_TYPE",
  );
}

const HEADER_ALIASES: Record<string, string[]> = {
  fullName: ["fullname", "full name", "name", "student name", "lead name", "contact name", "prospect"],
  companyName: ["companyname", "company name", "company", "organization", "organisation", "institution", "school", "college"],
  email: ["email", "email address", "e-mail", "mail"],
  phone: ["phone", "phone number", "mobile", "mobile number", "tel", "whatsapp", "contact number", "number"],
  city: ["city", "location", "town"],
  service: ["service", "course", "program", "campaign", "process", "product", "interest"],
  budget: ["budget", "value", "amount", "fee budget", "ticket value", "estimated budget"],
  source: ["source", "lead source", "channel", "origin"],
  status: ["status", "lead status", "stage"],
  notes: ["notes", "note", "comments", "comment", "remarks", "description"],
};

export function suggestColumnMapping(
  headers: string[],
  customFields: CustomFieldRow[] = [],
): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalized = headers.map((h) => ({
    raw: h,
    norm: h.trim().toLowerCase().replace(/[_-]+/g, " "),
  }));

  for (const field of MAPPABLE_LEAD_FIELDS) {
    const aliases = HEADER_ALIASES[field];
    const exact = normalized.find((h) => aliases.includes(h.norm));
    if (exact) mapping[field] = exact.raw;
  }

  for (const cf of customFields) {
    if (!cf.isActive) continue;
    const labelNorm = cf.label.trim().toLowerCase().replace(/[_-]+/g, " ");
    const keyNorm = cf.fieldKey.trim().toLowerCase().replace(/[_-]+/g, " ");
    const match = normalized.find(
      (h) => h.norm === labelNorm || h.norm === keyNorm,
    );
    if (match) mapping[`cf:${cf.fieldKey}`] = match.raw;
  }

  return mapping;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

async function parseUploadedFile(
  buffer: Buffer,
  fileName: string,
): Promise<{ fileType: ImportFileType; headers: string[]; rows: string[][] }> {
  if (!buffer || buffer.length === 0) {
    throw new AppError("Uploaded file is empty.", 400, "EMPTY_FILE");
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    throw new AppError(
      "File exceeds the 5 MB upload limit.",
      400,
      "FILE_TOO_LARGE",
    );
  }

  const fileType = detectFileType(fileName);
  let rawRows: string[][] = [];

  if (fileType === "CSV") {
    let text = buffer.toString("utf8");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    try {
      const parsed = parseCsv(text, {
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
      }) as unknown[][];
      rawRows = parsed.map((r) => r.map(cellToString));
    } catch (err: any) {
      throw new AppError(
        `Invalid CSV file: ${err?.message || "parse error"}`,
        400,
        "INVALID_CSV",
      );
    }
  } else {
    try {
      const sheetRows = await readSheet(buffer);
      rawRows = sheetRows
        .map((r) => r.map(cellToString))
        .filter((r) => r.some((cell) => cell !== ""));
    } catch (err: any) {
      throw new AppError(
        `Invalid Excel (.xlsx) file: ${err?.message || "parse error"}`,
        400,
        "INVALID_XLSX",
      );
    }
  }

  if (rawRows.length < 2) {
    throw new AppError(
      "File must include a header row and at least one data row.",
      400,
      "NO_DATA_ROWS",
    );
  }

  const headers = rawRows[0].map((h, idx) => h.trim() || `Column ${idx + 1}`);
  const dataRows = rawRows
    .slice(1)
    .filter((r) => r.some((cell) => cell.trim() !== ""));

  if (dataRows.length === 0) {
    throw new AppError("File contains no non-empty data rows.", 400, "NO_DATA_ROWS");
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new AppError(
      `Too many rows (${dataRows.length}). Maximum allowed is ${MAX_IMPORT_ROWS}.`,
      400,
      "TOO_MANY_ROWS",
    );
  }

  return { fileType, headers, rows: dataRows };
}

interface NormalizedRowData {
  rowNumber: number;
  fullName: string;
  companyName: string | null;
  email: string | null;
  emailNorm: string | null;
  phone: string | null;
  phoneDigits: string | null;
  city: string | null;
  service: string | null;
  budget: string | null;
  source: (typeof LEAD_SOURCES)[number] | null;
  status: string | null;
  customFields: Record<string, string | number | null>;
  notes: string | null;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SOURCE_SET = new Set<string>(LEAD_SOURCES);

function mapAndValidateRow(
  rawRow: string[],
  rowNumber: number,
  headerIdx: Map<string, number>,
  mapping: ColumnMapping,
  stages: LeadStageRow[],
  customFields: CustomFieldRow[],
): NormalizedRowData {
  const get = (fieldKey: string): string => {
    const colName = mapping[fieldKey];
    if (!colName) return "";
    const idx = headerIdx.get(colName);
    if (idx === undefined) return "";
    return (rawRow[idx] ?? "").trim();
  };

  const errors: string[] = [];
  const fullName = get("fullName").slice(0, 150);
  if (!fullName) errors.push("Full name is required");

  const rawEmail = get("email");
  let email: string | null = null;
  let emailNorm: string | null = null;
  if (rawEmail) {
    if (rawEmail.length > 255 || !EMAIL_RE.test(rawEmail)) {
      errors.push("Invalid email address");
    } else {
      email = rawEmail;
      emailNorm = normalizeEmail(rawEmail);
    }
  }

  const rawPhone = get("phone");
  let phone: string | null = null;
  let phoneDigits: string | null = null;
  if (rawPhone) {
    if (rawPhone.length > 40) {
      errors.push("Phone exceeds 40 characters");
    } else {
      phone = rawPhone;
      phoneDigits = normalizePhoneDigits(rawPhone);
      if (phoneDigits && phoneDigits.length < 5) {
        errors.push("Phone number has too few digits");
      }
    }
  }

  const rawBudget = get("budget");
  let budget: string | null = null;
  if (rawBudget) {
    const cleaned = rawBudget.replace(/[,₹$\s]/g, "");
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n < 0 || n > 999999999999.99) {
      errors.push("Invalid budget amount");
    } else {
      budget = n.toFixed(2);
    }
  }

  const rawSource = get("source").toUpperCase();
  let source: (typeof LEAD_SOURCES)[number] | null = null;
  if (rawSource) {
    if (SOURCE_SET.has(rawSource)) {
      source = rawSource as (typeof LEAD_SOURCES)[number];
    } else {
      errors.push(`Invalid source "${rawSource}"`);
    }
  }

  const rawStatus = get("status");
  let status: string | null = null;
  if (rawStatus) {
    const match = stages.find(
      (s) =>
        s.slug.toLowerCase() === rawStatus.toLowerCase() ||
        s.label.toLowerCase() === rawStatus.toLowerCase(),
    );
    if (match) {
      status = match.slug;
    } else {
      errors.push(`Invalid status "${rawStatus}"`);
    }
  }

  // Custom fields (cf:<key>)
  const rawCustom: Record<string, unknown> = {};
  for (const cf of customFields) {
    if (!cf.isActive) continue;
    const val = get(`cf:${cf.fieldKey}`);
    if (val !== "") rawCustom[cf.fieldKey] = val;
  }
  const cfResult = validateCustomFieldValues(customFields, rawCustom, {
    enforceRequired: false,
  });
  errors.push(...cfResult.errors);

  return {
    rowNumber,
    fullName,
    companyName: get("companyName") ? get("companyName").slice(0, 200) : null,
    email,
    emailNorm,
    phone,
    phoneDigits,
    city: get("city") ? get("city").slice(0, 120) : null,
    service: get("service") ? get("service").slice(0, 150) : null,
    budget,
    source,
    status,
    customFields: cfResult.values,
    notes: get("notes") ? get("notes").slice(0, 10000) : null,
    errors,
  };
}

interface ExistingLeadSnapshot {
  id: string;
  fullName: string;
  companyName: string | null;
  email: string | null;
  emailNorm: string | null;
  phone: string | null;
  phoneDigits: string | null;
  city: string | null;
  service: string | null;
  budget: string | null;
  source: (typeof LEAD_SOURCES)[number];
  status: string;
  customFieldsJson: unknown;
  notes: string | null;
}

async function loadExistingDuplicatesMap(
  workspaceId: string,
  parsedRows: NormalizedRowData[],
) {
  const emailSet = new Set<string>();
  const phoneSet = new Set<string>();
  for (const r of parsedRows) {
    if (r.errors.length > 0) continue;
    if (r.emailNorm) emailSet.add(r.emailNorm);
    if (r.phoneDigits) phoneSet.add(r.phoneDigits);
  }

  const byEmail = new Map<string, ExistingLeadSnapshot>();
  const byPhone = new Map<string, ExistingLeadSnapshot>();

  const selectCols = {
    id: leads.id,
    fullName: leads.fullName,
    companyName: leads.companyName,
    email: leads.email,
    emailNorm: leads.emailNorm,
    phone: leads.phone,
    phoneDigits: leads.phoneDigits,
    city: leads.city,
    service: leads.service,
    budget: leads.budget,
    source: leads.source,
    status: leads.status,
    customFieldsJson: leads.customFieldsJson,
    notes: leads.notes,
  };

  const emails = Array.from(emailSet);
  for (let i = 0; i < emails.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = emails.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rows = await db
      .select(selectCols)
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.emailNorm, chunk)));
    for (const row of rows) {
      if (row.emailNorm && !byEmail.has(row.emailNorm)) byEmail.set(row.emailNorm, row);
      if (row.phoneDigits && !byPhone.has(row.phoneDigits)) byPhone.set(row.phoneDigits, row);
    }
  }

  const phones = Array.from(phoneSet);
  for (let i = 0; i < phones.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = phones.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rows = await db
      .select(selectCols)
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.phoneDigits, chunk)));
    for (const row of rows) {
      if (row.phoneDigits && !byPhone.has(row.phoneDigits)) byPhone.set(row.phoneDigits, row);
      if (row.emailNorm && !byEmail.has(row.emailNorm)) byEmail.set(row.emailNorm, row);
    }
  }

  return { byEmail, byPhone };
}

function buildErrorCsv(
  errors: Array<{
    row: number;
    fullName: string;
    email: string;
    phone: string;
    reason: string;
  }>,
): string {
  const header = ["Row", "Full Name", "Email", "Phone", "Error"].join(",");
  const lines = errors.map((e) =>
    [e.row, e.fullName, e.email, e.phone, e.reason].map(csvEscape).join(","),
  );
  return [header, ...lines].join("\r\n") + "\r\n";
}

function parseJson<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== "string") return val as T;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

async function getDbSession(actor: CrmActor, uploadId: string) {
  await pruneExpiredInDb();
  const [row] = await db
    .select()
    .from(crmImportSessions)
    .where(
      and(
        eq(crmImportSessions.id, uploadId),
        eq(crmImportSessions.workspaceId, actor.workspaceId),
        eq(crmImportSessions.userId, actor.id),
      ),
    )
    .limit(1);

  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw new AppError(
      "Upload session expired or not found. Please upload the file again.",
      404,
      "UPLOAD_EXPIRED",
    );
  }
  return {
    id: row.id,
    fileName: row.fileName,
    fileType: row.fileType as ImportFileType,
    headers: parseJson<string[]>(row.headersJson, []),
    rows: parseJson<string[][]>(row.rowsJson, []),
  };
}

function assertMappingValid(headers: string[], mapping: ColumnMapping) {
  if (!mapping.fullName) {
    throw new AppError(
      "Please map a column to Full Name before continuing.",
      400,
      "MISSING_NAME_MAPPING",
    );
  }
  const headerSet = new Set(headers);
  for (const [, col] of Object.entries(mapping)) {
    if (col && !headerSet.has(col)) {
      throw new AppError(
        `Mapped column "${col}" does not exist in the uploaded file.`,
        400,
        "INVALID_COLUMN_MAPPING",
      );
    }
  }
}

export class CrmImportService {
  async generateTemplate(format: "csv" | "xlsx") {
    const headers = [
      "Full Name",
      "Company Name",
      "Email",
      "Phone",
      "City",
      "Service",
      "Budget",
      "Source",
      "Status",
      "Notes",
    ];
    const sampleRows = [
      [
        "Aarav Sharma",
        "Sample Edu Pvt Ltd",
        "aarav.sample@example.test",
        "+91 9876543210",
        "Mumbai",
        "MBA",
        "50000",
        "WEBSITE",
        "NEW",
        "Fake sample row — replace with your own data",
      ],
      [
        "Diya Verma",
        "Demo Studio",
        "diya.demo@example.test",
        "+91 9123456789",
        "Delhi",
        "SEO",
        "35000",
        "REFERRAL",
        "CONTACTED",
        "Fake sample row — consent is never imported automatically",
      ],
    ];

    if (format === "xlsx") {
      const sheetData = [
        headers.map((h) => ({ value: sanitizeSpreadsheetCell(h), fontWeight: "bold" as const })),
        ...sampleRows.map((row) =>
          row.map((cell) => ({ value: sanitizeSpreadsheetCell(cell) })),
        ),
      ];
      const out = await writeXlsxFile(sheetData as any, { buffer: true } as any);
      const buffer: Buffer = await (out as any).toBuffer();
      return {
        buffer,
        fileName: "origin-crm-leads-template.xlsx",
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      };
    }

    const csv =
      [headers, ...sampleRows]
        .map((row) => row.map(csvEscape).join(","))
        .join("\r\n") + "\r\n";
    return {
      buffer: Buffer.from(csv, "utf8"),
      fileName: "origin-crm-leads-template.csv",
      contentType: "text/csv; charset=utf-8",
    };
  }

  async parseUpload(actor: CrmActor, buffer: Buffer, fileName: string) {
    await pruneExpiredInDb();
    const parsed = await parseUploadedFile(buffer, fileName);
    const customFields = (
      await crmPhase1BService.listCustomFields(actor.workspaceId)
    ).filter((f) => f.isActive);

    const id = uuidv4();
    await db.insert(crmImportSessions).values({
      id,
      workspaceId: actor.workspaceId,
      userId: actor.id,
      fileName: fileName.slice(0, 255),
      fileType: parsed.fileType,
      headersJson: parsed.headers,
      rowsJson: JSON.stringify(parsed.rows),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    const mappableFields = [
      ...MAPPABLE_LEAD_FIELDS,
      ...customFields.map((cf) => `cf:${cf.fieldKey}`),
    ];

    return {
      uploadId: id,
      fileName: fileName.slice(0, 255),
      fileType: parsed.fileType,
      totalRows: parsed.rows.length,
      headers: parsed.headers,
      suggestedMapping: suggestColumnMapping(parsed.headers, customFields),
      sampleRows: parsed.rows.slice(0, 5),
      mappableFields,
      customFieldLabels: Object.fromEntries(
        customFields.map((cf) => [`cf:${cf.fieldKey}`, cf.label]),
      ),
    };
  }

  async previewImport(
    actor: CrmActor,
    uploadId: string,
    mapping: ColumnMapping,
    duplicateMode: ImportDuplicateMode = "SKIP",
  ) {
    const session = await getDbSession(actor, uploadId);
    assertMappingValid(session.headers, mapping);

    const [stages, customFields] = await Promise.all([
      crmPhase1BService.listLeadStages(actor.workspaceId),
      crmPhase1BService.listCustomFields(actor.workspaceId),
    ]);

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(raw, i + 2, headerIdx, mapping, stages, customFields),
    );

    const { byEmail, byPhone } = await loadExistingDuplicatesMap(
      actor.workspaceId,
      mappedRows,
    );

    const seenEmail = new Set<string>();
    const seenPhone = new Set<string>();
    let validNewCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;

    const previewRows: Array<{
      rowNumber: number;
      fullName: string;
      email: string | null;
      phone: string | null;
      city: string | null;
      service: string | null;
      action: "CREATE" | "SKIP" | "UPDATE" | "ERROR";
      reason: string | null;
    }> = [];
    const previewErrors: Array<{
      rowNumber: number;
      fullName: string;
      reason: string;
    }> = [];

    for (const r of mappedRows) {
      let action: "CREATE" | "SKIP" | "UPDATE" | "ERROR" = "CREATE";
      let reason: string | null = null;

      if (r.errors.length > 0) {
        action = "ERROR";
        reason = r.errors.join("; ");
        errorCount++;
        if (previewErrors.length < 50) {
          previewErrors.push({
            rowNumber: r.rowNumber,
            fullName: r.fullName || "(empty)",
            reason,
          });
        }
      } else {
        const dupDb =
          (r.emailNorm && byEmail.get(r.emailNorm)) ||
          (r.phoneDigits && byPhone.get(r.phoneDigits));
        const dupInFile =
          (r.emailNorm && seenEmail.has(r.emailNorm)) ||
          (r.phoneDigits && seenPhone.has(r.phoneDigits));

        if (dupDb || dupInFile) {
          duplicateCount++;
          action = duplicateMode === "UPDATE" ? "UPDATE" : "SKIP";
          reason = dupDb
            ? "Matches existing lead (email/phone)"
            : "Duplicate within file";
        } else {
          validNewCount++;
        }

        if (r.emailNorm) seenEmail.add(r.emailNorm);
        if (r.phoneDigits) seenPhone.add(r.phoneDigits);
      }

      if (previewRows.length < 20) {
        previewRows.push({
          rowNumber: r.rowNumber,
          fullName: r.fullName,
          email: r.email,
          phone: r.phone,
          city: r.city,
          service: r.service,
          action,
          reason,
        });
      }
    }

    return {
      totalRows: mappedRows.length,
      validNewCount,
      duplicateCount,
      errorCount,
      duplicateMode,
      previewRows,
      previewErrors,
    };
  }

  async confirmImport(
    actor: CrmActor,
    uploadId: string,
    mapping: ColumnMapping,
    duplicateMode: ImportDuplicateMode = "SKIP",
  ) {
    const startedAt = Date.now();
    const session = await getDbSession(actor, uploadId);
    assertMappingValid(session.headers, mapping);

    const [stages, customFields, assignRules, activeUserIds] = await Promise.all([
      crmPhase1BService.listLeadStages(actor.workspaceId),
      crmPhase1BService.listCustomFields(actor.workspaceId),
      crmPhase1BService.listAssignmentRules(actor.workspaceId),
      crmPhase1BService.getActiveInternalUserIds(actor.workspaceId),
    ]);
    const preloadedRules = { rules: assignRules, activeUserIds };

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(raw, i + 2, headerIdx, mapping, stages, customFields),
    );

    const { byEmail, byPhone } = await loadExistingDuplicatesMap(
      actor.workspaceId,
      mappedRows,
    );

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const errorEntries: Array<{
      row: number;
      fullName: string;
      email: string;
      phone: string;
      reason: string;
    }> = [];

    const now = new Date();
    const defaultStage = stages.find((s) => s.isDefault)?.slug || "NEW";

    for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
      const batch = mappedRows.slice(i, i + BATCH_SIZE);
      const toInsert: Array<typeof leads.$inferInsert> = [];
      const toUpdate: Array<{ id: string; patch: Record<string, any> }> = [];
      const assignLogsBatch: Array<typeof crmAssignmentLogs.$inferInsert> = [];

      for (const r of batch) {
        if (r.errors.length > 0) {
          errorCount++;
          errorEntries.push({
            row: r.rowNumber,
            fullName: r.fullName,
            email: r.email || "",
            phone: r.phone || "",
            reason: r.errors.join("; "),
          });
          continue;
        }

        const existing =
          (r.emailNorm ? byEmail.get(r.emailNorm) : undefined) ||
          (r.phoneDigits ? byPhone.get(r.phoneDigits) : undefined);

        if (existing) {
          if (duplicateMode === "SKIP") {
            skippedCount++;
            continue;
          }
          const patch: Record<string, any> = {};
          if (r.fullName) patch.fullName = r.fullName;
          if (r.companyName) patch.companyName = r.companyName;
          if (r.email) {
            patch.email = r.email;
            patch.emailNorm = r.emailNorm;
          }
          if (r.phone) {
            patch.phone = r.phone;
            patch.phoneDigits = r.phoneDigits;
          }
          if (r.city) patch.city = r.city;
          if (r.service) patch.service = r.service;
          if (r.budget !== null) patch.budget = r.budget;
          if (r.source) patch.source = r.source;
          if (r.status) patch.status = r.status;
          if (r.notes) patch.notes = r.notes;
          if (Object.keys(r.customFields).length > 0) {
            const curCf = parseJson<Record<string, any>>(existing.customFieldsJson, {});
            patch.customFieldsJson = { ...curCf, ...r.customFields };
          }

          if (Object.keys(patch).length > 0) {
            toUpdate.push({ id: existing.id, patch });
            updatedCount++;
            Object.assign(existing, patch);
            if (patch.emailNorm) byEmail.set(patch.emailNorm, existing);
            if (patch.phoneDigits) byPhone.set(patch.phoneDigits, existing);
          } else {
            skippedCount++;
          }
          continue;
        }

        // Round-robin assignment rule (only when rules exist)
        let ownerId: string | null = actor.id;
        let assignLog: typeof crmAssignmentLogs.$inferInsert | null = null;
        if (assignRules.some((rl) => rl.isActive)) {
          const picked = await crmPhase1BService.pickAssigneeByRules(
            actor.workspaceId,
            { source: r.source ?? "OTHER", service: r.service, city: r.city },
            preloadedRules,
          );
          if (picked.matched) {
            ownerId = picked.assignedToId; // null => unassigned fallback!
            assignLog = {
              id: uuidv4(),
              workspaceId: actor.workspaceId,
              leadId: null, // filled below
              ruleId: picked.ruleId,
              assignedToId: picked.assignedToId,
              reason: picked.reason.slice(0, 255),
            };
          }
        }

        const id = uuidv4();
        if (assignLog) {
          assignLog.leadId = id;
          assignLogsBatch.push(assignLog);
        }

        const insertRow: typeof leads.$inferInsert = {
          id,
          workspaceId: actor.workspaceId,
          fullName: r.fullName,
          companyName: r.companyName,
          email: r.email,
          emailNorm: r.emailNorm,
          phone: r.phone,
          phoneDigits: r.phoneDigits,
          city: r.city,
          service: r.service,
          budget: r.budget,
          source: r.source ?? "OTHER",
          status: r.status ?? defaultStage,
          customFieldsJson:
            Object.keys(r.customFields).length > 0 ? r.customFields : null,
          consentStatus: "UNKNOWN",
          dndCall: false,
          dndWhatsapp: false,
          dndEmail: false,
          consentUpdatedAt: null,
          consentSource: null,
          notes: r.notes,
          ownerId,
          createdById: actor.id,
          createdAt: now,
          updatedAt: now,
        };
        toInsert.push(insertRow);
        importedCount++;

        const snap: ExistingLeadSnapshot = {
          id,
          fullName: r.fullName,
          companyName: r.companyName,
          email: r.email,
          emailNorm: r.emailNorm,
          phone: r.phone,
          phoneDigits: r.phoneDigits,
          city: r.city,
          service: r.service,
          budget: r.budget,
          source: r.source ?? "OTHER",
          status: r.status ?? defaultStage,
          customFieldsJson: insertRow.customFieldsJson,
          notes: r.notes,
        };
        if (r.emailNorm) byEmail.set(r.emailNorm, snap);
        if (r.phoneDigits) byPhone.set(r.phoneDigits, snap);
      }

      if (toInsert.length > 0 || toUpdate.length > 0) {
        await db.transaction(async (tx) => {
          if (toInsert.length > 0) await tx.insert(leads).values(toInsert);
          if (assignLogsBatch.length > 0) {
            await tx.insert(crmAssignmentLogs).values(assignLogsBatch);
          }
          for (const upd of toUpdate) {
            await tx
              .update(leads)
              .set(upd.patch)
              .where(
                and(eq(leads.workspaceId, actor.workspaceId), eq(leads.id, upd.id)),
              );
          }
        });
      }
    }

    const logId = uuidv4();
    const hasErrorReport = errorEntries.length > 0;
    const errorReportCsv = hasErrorReport ? buildErrorCsv(errorEntries) : null;
    const errorReportExpiresAt = hasErrorReport
      ? new Date(Date.now() + SESSION_TTL_MS)
      : null;

    await db.insert(crmImportLogs).values({
      id: logId,
      workspaceId: actor.workspaceId,
      userId: actor.id,
      fileName: session.fileName,
      fileType: session.fileType,
      duplicateMode,
      totalRows: mappedRows.length,
      importedCount,
      updatedCount,
      skippedCount,
      errorCount,
      status: "COMPLETED",
      errorReportCsv,
      errorReportExpiresAt,
      createdAt: new Date(),
    });

    await activityService.logActivity({
      userId: actor.id,
      workspaceId: actor.workspaceId,
      action: "Create",
      actionTitle: `Imported leads from "${session.fileName}" (${importedCount} added, ${updatedCount} updated, ${skippedCount} skipped, ${errorCount} errors)`,
      entityType: "lead_import",
      entityId: logId,
      details: {
        fileType: session.fileType,
        duplicateMode,
        totalRows: mappedRows.length,
        importedCount,
        updatedCount,
        skippedCount,
        errorCount,
      },
      ipAddress: actor.ipAddress,
    });

    // Clean up DB upload session immediately after confirm
    await db
      .delete(crmImportSessions)
      .where(eq(crmImportSessions.id, uploadId));

    return {
      logId,
      fileName: session.fileName,
      fileType: session.fileType,
      duplicateMode,
      totalRows: mappedRows.length,
      importedCount,
      updatedCount,
      skippedCount,
      errorCount,
      hasErrorReport,
      durationMs: Date.now() - startedAt,
    };
  }

  async getErrorReport(workspaceId: string, logId: string) {
    await pruneExpiredInDb();
    const [row] = await db
      .select({
        id: crmImportLogs.id,
        errorReportCsv: crmImportLogs.errorReportCsv,
        errorReportExpiresAt: crmImportLogs.errorReportExpiresAt,
      })
      .from(crmImportLogs)
      .where(
        and(
          eq(crmImportLogs.id, logId),
          eq(crmImportLogs.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (
      !row ||
      !row.errorReportCsv ||
      (row.errorReportExpiresAt && row.errorReportExpiresAt.getTime() <= Date.now())
    ) {
      throw new AppError(
        "Error report not found or expired.",
        404,
        "ERROR_REPORT_NOT_FOUND",
      );
    }

    return {
      csv: row.errorReportCsv,
      fileName: `lead-import-errors-${logId.slice(0, 8)}.csv`,
    };
  }

  async listImportLogs(workspaceId: string) {
    const rows = await db
      .select({
        id: crmImportLogs.id,
        fileName: crmImportLogs.fileName,
        fileType: crmImportLogs.fileType,
        duplicateMode: crmImportLogs.duplicateMode,
        totalRows: crmImportLogs.totalRows,
        importedCount: crmImportLogs.importedCount,
        updatedCount: crmImportLogs.updatedCount,
        skippedCount: crmImportLogs.skippedCount,
        errorCount: crmImportLogs.errorCount,
        status: crmImportLogs.status,
        userId: crmImportLogs.userId,
        createdAt: crmImportLogs.createdAt,
      })
      .from(crmImportLogs)
      .where(eq(crmImportLogs.workspaceId, workspaceId))
      .orderBy(desc(crmImportLogs.createdAt))
      .limit(50);

    const userIds = Array.from(
      new Set(rows.map((r) => r.userId).filter((x): x is string => Boolean(x))),
    );
    const userMap = new Map<string, { id: string; name: string }>();
    if (userIds.length > 0) {
      const uRows = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, userIds));
      for (const u of uRows) userMap.set(u.id, u);
    }

    return rows.map((r) => ({
      ...r,
      importedBy: r.userId ? userMap.get(r.userId) ?? null : null,
    }));
  }
}

export const crmImportService = new CrmImportService();
