import { v4 as uuidv4 } from "uuid";
import { parse as parseCsv } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { crmImportLogs, leads, users } from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";
import { LEAD_SOURCES, LEAD_STATUSES } from "./crm.validation";
import { normalizeEmail, normalizePhoneDigits } from "./crm.verticals";
import type { CrmActor } from "./crm.service";

const activityService = new ActivityService();

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 10000;
const BATCH_SIZE = 250;
const LOOKUP_CHUNK_SIZE = 500;
const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_UPLOAD_SESSIONS = 10;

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

export type MappableLeadField = (typeof MAPPABLE_LEAD_FIELDS)[number];
export type ColumnMapping = Partial<Record<MappableLeadField, string>>;

interface UploadSession {
  id: string;
  workspaceId: string;
  userId: string;
  fileName: string;
  fileType: ImportFileType;
  headers: string[];
  rows: string[][];
  expiresAt: number;
}

interface ErrorReportEntry {
  csv: string;
  fileName: string;
  workspaceId: string;
  expiresAt: number;
}

const uploadSessions = new Map<string, UploadSession>();
const errorReports = new Map<string, ErrorReportEntry>();

function pruneExpired() {
  const now = Date.now();
  for (const [k, v] of uploadSessions.entries()) {
    if (v.expiresAt <= now) uploadSessions.delete(k);
  }
  for (const [k, v] of errorReports.entries()) {
    if (v.expiresAt <= now) errorReports.delete(k);
  }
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

const HEADER_ALIASES: Record<MappableLeadField, string[]> = {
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

export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalized = headers.map((h) => ({
    raw: h,
    norm: h.trim().toLowerCase().replace(/[_-]+/g, " "),
  }));

  for (const field of MAPPABLE_LEAD_FIELDS) {
    const aliases = HEADER_ALIASES[field];
    const exact = normalized.find((h) => aliases.includes(h.norm));
    if (exact) {
      mapping[field] = exact.raw;
    }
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
    // Strip UTF-8 BOM if present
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
  rowNumber: number; // 1-based Excel/CSV row (header = row 1, first data = row 2)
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
  status: (typeof LEAD_STATUSES)[number] | null;
  notes: string | null;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SOURCE_SET = new Set<string>(LEAD_SOURCES);
const STATUS_SET = new Set<string>(LEAD_STATUSES);

function mapAndValidateRow(
  rawRow: string[],
  rowNumber: number,
  headerIdx: Map<string, number>,
  mapping: ColumnMapping,
): NormalizedRowData {
  const get = (field: MappableLeadField): string => {
    const colName = mapping[field];
    if (!colName) return "";
    const idx = headerIdx.get(colName);
    if (idx === undefined) return "";
    return (rawRow[idx] ?? "").trim();
  };

  const errors: string[] = [];
  const fullName = get("fullName").slice(0, 150);
  if (!fullName) {
    errors.push("Full name is required");
  }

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

  const rawStatus = get("status").toUpperCase();
  let status: (typeof LEAD_STATUSES)[number] | null = null;
  if (rawStatus) {
    if (STATUS_SET.has(rawStatus)) {
      status = rawStatus as (typeof LEAD_STATUSES)[number];
    } else {
      errors.push(`Invalid status "${rawStatus}"`);
    }
  }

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
  status: (typeof LEAD_STATUSES)[number];
  notes: string | null;
}

async function loadExistingDuplicatesMap(
  workspaceId: string,
  parsedRows: NormalizedRowData[],
): Promise<{
  byEmail: Map<string, ExistingLeadSnapshot>;
  byPhone: Map<string, ExistingLeadSnapshot>;
}> {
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
    notes: leads.notes,
  };

  const emails = Array.from(emailSet);
  for (let i = 0; i < emails.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = emails.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rows = await db
      .select(selectCols)
      .from(leads)
      .where(
        and(eq(leads.workspaceId, workspaceId), inArray(leads.emailNorm, chunk)),
      );
    for (const row of rows) {
      if (row.emailNorm && !byEmail.has(row.emailNorm)) {
        byEmail.set(row.emailNorm, row);
      }
      if (row.phoneDigits && !byPhone.has(row.phoneDigits)) {
        byPhone.set(row.phoneDigits, row);
      }
    }
  }

  const phones = Array.from(phoneSet);
  for (let i = 0; i < phones.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = phones.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rows = await db
      .select(selectCols)
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, workspaceId),
          inArray(leads.phoneDigits, chunk),
        ),
      );
    for (const row of rows) {
      if (row.phoneDigits && !byPhone.has(row.phoneDigits)) {
        byPhone.set(row.phoneDigits, row);
      }
      if (row.emailNorm && !byEmail.has(row.emailNorm)) {
        byEmail.set(row.emailNorm, row);
      }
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

function getSession(actor: CrmActor, uploadId: string): UploadSession {
  pruneExpired();
  const s = uploadSessions.get(uploadId);
  if (
    !s ||
    s.workspaceId !== actor.workspaceId ||
    s.userId !== actor.id
  ) {
    throw new AppError(
      "Upload session expired or not found. Please upload the file again.",
      404,
      "UPLOAD_EXPIRED",
    );
  }
  return s;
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
  for (const field of MAPPABLE_LEAD_FIELDS) {
    const col = mapping[field];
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
    pruneExpired();
    if (uploadSessions.size >= MAX_UPLOAD_SESSIONS) {
      const oldestKey = uploadSessions.keys().next().value;
      if (oldestKey) uploadSessions.delete(oldestKey);
    }

    const parsed = await parseUploadedFile(buffer, fileName);
    const id = uuidv4();
    const session: UploadSession = {
      id,
      workspaceId: actor.workspaceId,
      userId: actor.id,
      fileName: fileName.slice(0, 255),
      fileType: parsed.fileType,
      headers: parsed.headers,
      rows: parsed.rows,
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    uploadSessions.set(id, session);

    return {
      uploadId: id,
      fileName: session.fileName,
      fileType: session.fileType,
      totalRows: session.rows.length,
      headers: session.headers,
      suggestedMapping: suggestColumnMapping(session.headers),
      sampleRows: session.rows.slice(0, 5),
      mappableFields: MAPPABLE_LEAD_FIELDS,
    };
  }

  async previewImport(
    actor: CrmActor,
    uploadId: string,
    mapping: ColumnMapping,
    duplicateMode: ImportDuplicateMode = "SKIP",
  ) {
    const session = getSession(actor, uploadId);
    assertMappingValid(session.headers, mapping);

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(raw, i + 2, headerIdx, mapping),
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
    const session = getSession(actor, uploadId);
    assertMappingValid(session.headers, mapping);

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(raw, i + 2, headerIdx, mapping),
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

    for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
      const batch = mappedRows.slice(i, i + BATCH_SIZE);
      const toInsert: Array<typeof leads.$inferInsert> = [];
      const toUpdate: Array<{ id: string; patch: Record<string, any> }> = [];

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
          // UPDATE mode: NEVER overwrite existing non-empty values with blanks,
          // and NEVER touch consent/DND fields automatically!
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

          if (Object.keys(patch).length > 0) {
            toUpdate.push({ id: existing.id, patch });
            updatedCount++;
            // Update in-memory maps so later rows in the same file see fresh values
            Object.assign(existing, patch);
            if (patch.emailNorm) byEmail.set(patch.emailNorm, existing);
            if (patch.phoneDigits) byPhone.set(patch.phoneDigits, existing);
          } else {
            skippedCount++;
          }
          continue;
        }

        // New lead — NEVER set consent automatically!
        const id = uuidv4();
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
          status: r.status ?? "NEW",
          consentStatus: "UNKNOWN",
          dndCall: false,
          dndWhatsapp: false,
          dndEmail: false,
          consentUpdatedAt: null,
          consentSource: null,
          notes: r.notes,
          ownerId: actor.id,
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
          status: r.status ?? "NEW",
          notes: r.notes,
        };
        if (r.emailNorm) byEmail.set(r.emailNorm, snap);
        if (r.phoneDigits) byPhone.set(r.phoneDigits, snap);
      }

      if (toInsert.length > 0 || toUpdate.length > 0) {
        await db.transaction(async (tx) => {
          if (toInsert.length > 0) {
            await tx.insert(leads).values(toInsert);
          }
          for (const upd of toUpdate) {
            await tx
              .update(leads)
              .set(upd.patch)
              .where(
                and(
                  eq(leads.workspaceId, actor.workspaceId),
                  eq(leads.id, upd.id),
                ),
              );
          }
        });
      }
    }

    const logId = uuidv4();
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

    // Clean up upload session immediately after confirm
    uploadSessions.delete(uploadId);

    let hasErrorReport = false;
    if (errorEntries.length > 0) {
      hasErrorReport = true;
      errorReports.set(logId, {
        csv: buildErrorCsv(errorEntries),
        fileName: `lead-import-errors-${logId.slice(0, 8)}.csv`,
        workspaceId: actor.workspaceId,
        expiresAt: Date.now() + SESSION_TTL_MS,
      });
    }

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

  getErrorReport(workspaceId: string, logId: string) {
    pruneExpired();
    const report = errorReports.get(logId);
    if (!report || report.workspaceId !== workspaceId) {
      throw new AppError(
        "Error report not found or expired.",
        404,
        "ERROR_REPORT_NOT_FOUND",
      );
    }
    return report;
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
