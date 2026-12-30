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
  workspaces,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";
import { LEAD_SOURCES } from "./crm.validation";
import {
  isValidVerticalType,
  normalizeEmail,
  normalizePhoneDigits,
  type VerticalType,
} from "./crm.verticals";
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
  "altPhone",
  "city",
  "state",
  "dob",
  "guardianName",
  "guardianRelation",
  "guardianPhone",
  "guardianEmail",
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
  "budget",
  "designation",
  "industry",
  "companySize",
  "requirement",
  "expectedValue",
  "expectedCloseDate",
  "clientAccount",
  "preferredLanguage",
  "callOutcome",
  "callbackAt",
  "callAttempts",
  "nextFollowUpAt",
  "source",
  "medium",
  "campaign",
  "status",
  "notes",
] as const;

export const MAPPABLE_FIELDS_BY_VERTICAL: Record<
  VerticalType,
  readonly string[]
> = {
  EDUCATION: [
    "fullName",
    "phone",
    "altPhone",
    "email",
    "city",
    "state",
    "dob",
    "guardianName",
    "guardianRelation",
    "guardianPhone",
    "guardianEmail",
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
    "budget",
    "source",
    "medium",
    "campaign",
    "status",
    "nextFollowUpAt",
    "notes",
  ],
  SALES: [
    "fullName",
    "companyName",
    "designation",
    "industry",
    "companySize",
    "email",
    "phone",
    "altPhone",
    "city",
    "state",
    "service",
    "requirement",
    "expectedValue",
    "expectedCloseDate",
    "budget",
    "source",
    "medium",
    "campaign",
    "status",
    "nextFollowUpAt",
    "notes",
  ],
  BPO: [
    "fullName",
    "phone",
    "altPhone",
    "email",
    "city",
    "state",
    "clientAccount",
    "service",
    "preferredLanguage",
    "callOutcome",
    "callbackAt",
    "callAttempts",
    "source",
    "medium",
    "campaign",
    "status",
    "nextFollowUpAt",
    "notes",
  ],
};

async function getWorkspaceVertical(
  workspaceId: string,
): Promise<VerticalType> {
  const [ws] = await db
    .select({ verticalType: workspaces.verticalType })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return ws && isValidVerticalType(ws.verticalType) ? ws.verticalType : "SALES";
}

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
  email: ["email", "email address", "e-mail", "mail", "student email"],
  phone: ["phone", "phone number", "mobile", "mobile number", "tel", "whatsapp", "contact number", "number", "student phone"],
  altPhone: ["altphone", "alt phone", "alternate phone", "secondary phone", "other phone", "alternate mobile"],
  city: ["city", "location", "town"],
  state: ["state", "province", "region"],
  dob: ["dob", "date of birth", "birth date", "birthdate"],
  guardianName: ["guardianname", "guardian name", "parent name", "parent", "guardian", "father name", "mother name"],
  guardianRelation: ["guardianrelation", "guardian relation", "relation", "relationship"],
  guardianPhone: ["guardianphone", "guardian phone", "parent phone", "guardian mobile", "parent mobile"],
  guardianEmail: ["guardianemail", "guardian email", "parent email"],
  currentStatus: ["currentstatus", "current status", "student status", "academic status"],
  schoolCollege: ["schoolcollege", "school/college", "school college", "school", "current school", "current college"],
  age: ["age", "student age"],
  medium: ["medium", "lead medium", "utm medium"],
  campaign: ["campaign", "lead campaign", "utm campaign"],
  lastQualification: ["lastqualification", "last qualification", "qualification", "education", "degree"],
  boardUniversity: ["boarduniversity", "board university", "board", "university", "board/university", "school board"],
  passingYear: ["passingyear", "passing year", "year of passing", "graduation year"],
  marksPercent: ["markspercent", "marks", "percentage", "marks %", "cgpa", "grade"],
  service: ["service", "course", "program", "campaign", "process", "product", "interest", "interested course"],
  courseLevel: ["courselevel", "course level", "level", "degree level", "ug/pg"],
  intakeYear: ["intakeyear", "intake year", "admission year", "batch year"],
  preferredCollege: ["preferredcollege", "preferred college", "college", "target college", "preferred institution"],
  preferredCity: ["preferredcity", "preferred city", "study city", "target city"],
  budget: ["budget", "value", "amount", "fee budget", "ticket value", "estimated budget"],
  designation: ["designation", "title", "job title", "role", "position"],
  industry: ["industry", "sector", "vertical"],
  companySize: ["companysize", "company size", "team size", "employees", "headcount"],
  requirement: ["requirement", "requirements", "need", "scope", "project requirement"],
  expectedValue: ["expectedvalue", "expected value", "deal value", "expected deal value"],
  expectedCloseDate: ["expectedclosedate", "expected close date", "close date", "target close date"],
  clientAccount: ["clientaccount", "client account", "account", "client"],
  preferredLanguage: ["preferredlanguage", "preferred language", "language"],
  callOutcome: ["calloutcome", "call outcome", "outcome", "disposition", "call status"],
  callbackAt: ["callbackat", "callback time", "callback", "callback date", "call back time"],
  callAttempts: ["callattempts", "call attempts", "attempts", "tries"],
  nextFollowUpAt: ["nextfollowupat", "next follow up", "next follow-up", "follow up", "follow-up date", "followup"],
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
  altPhone: string | null;
  altPhoneDigits: string | null;
  city: string | null;
  state: string | null;
  dob: string | null;
  guardianName: string | null;
  guardianRelation: string | null;
  guardianPhone: string | null;
  guardianPhoneDigits: string | null;
  guardianEmail: string | null;
  guardianEmailNorm: string | null;
  currentStatus: string | null;
  schoolCollege: string | null;
  age: number | null;
  lastQualification: string | null;
  boardUniversity: string | null;
  passingYear: number | null;
  marksPercent: string | null;
  service: string | null;
  courseLevel: string | null;
  intakeYear: number | null;
  preferredCollege: string | null;
  preferredCity: string | null;
  budget: string | null;
  designation: string | null;
  industry: string | null;
  companySize: string | null;
  requirement: string | null;
  expectedValue: string | null;
  expectedCloseDate: string | null;
  clientAccount: string | null;
  preferredLanguage: string | null;
  callOutcome: string | null;
  callbackAt: Date | null;
  callAttempts: number | null;
  nextFollowUpAt: Date | null;
  source: (typeof LEAD_SOURCES)[number] | null;
  medium: string | null;
  campaign: string | null;
  status: string | null;
  customFields: Record<string, string | number | null>;
  notes: string | null;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE_SET = new Set<string>(LEAD_SOURCES);

function parseMoneyCell(raw: string, label: string, errors: string[]): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,₹$\s]/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 999999999999.99) {
    errors.push(`Invalid ${label}`);
    return null;
  }
  return n.toFixed(2);
}

function parseIntCell(raw: string, label: string, min: number, max: number, errors: string[]): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min || n > max) {
    errors.push(`Invalid ${label}`);
    return null;
  }
  return n;
}

function parseDateTimeCell(raw: string, label: string, errors: string[]): Date | null {
  if (!raw) return null;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) {
    errors.push(`Invalid ${label}`);
    return null;
  }
  return dt;
}

function mapAndValidateRow(
  rawRow: string[],
  rowNumber: number,
  headerIdx: Map<string, number>,
  mapping: ColumnMapping,
  stages: LeadStageRow[],
  customFields: CustomFieldRow[],
  verticalType: VerticalType,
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
      if (!phoneDigits || phoneDigits.length < 5) {
        errors.push("Phone number has too few digits");
      }
    }
  }
  if (!phoneDigits && !emailNorm) {
    errors.push("Mobile or email is required");
  }

  const rawAltPhone = get("altPhone");
  let altPhone: string | null = null;
  let altPhoneDigits: string | null = null;
  if (rawAltPhone) {
    if (rawAltPhone.length > 40) {
      errors.push("Alternate phone exceeds 40 characters");
    } else {
      altPhone = rawAltPhone;
      altPhoneDigits = normalizePhoneDigits(rawAltPhone);
      if (!altPhoneDigits || altPhoneDigits.length < 5) {
        errors.push("Alternate phone has too few digits");
      }
    }
  }

  const rawDob = get("dob");
  let dob: string | null = null;
  if (rawDob) {
    if (!DATE_RE.test(rawDob) || Number.isNaN(new Date(`${rawDob}T00:00:00Z`).getTime())) {
      errors.push("DOB must be YYYY-MM-DD");
    } else if (rawDob > new Date().toISOString().slice(0, 10)) {
      errors.push("DOB cannot be in the future");
    } else {
      dob = rawDob;
    }
  }

  const rawGuardianPhone = get("guardianPhone");
  let guardianPhone: string | null = null;
  let guardianPhoneDigits: string | null = null;
  if (rawGuardianPhone) {
    guardianPhone = rawGuardianPhone.slice(0, 40);
    guardianPhoneDigits = normalizePhoneDigits(guardianPhone);
  }

  const rawGuardianEmail = get("guardianEmail");
  let guardianEmail: string | null = null;
  let guardianEmailNorm: string | null = null;
  if (rawGuardianEmail) {
    if (rawGuardianEmail.length > 255 || !EMAIL_RE.test(rawGuardianEmail)) {
      errors.push("Invalid guardian email");
    } else {
      guardianEmail = rawGuardianEmail;
      guardianEmailNorm = normalizeEmail(rawGuardianEmail);
    }
  }

  const rawCloseDate = get("expectedCloseDate");
  let expectedCloseDate: string | null = null;
  if (rawCloseDate) {
    if (!DATE_RE.test(rawCloseDate)) {
      errors.push("Expected close date must be YYYY-MM-DD");
    } else {
      expectedCloseDate = rawCloseDate;
    }
  }

  const budget = parseMoneyCell(get("budget"), "budget amount", errors);
  const expectedValue = parseMoneyCell(get("expectedValue"), "expected value", errors);
  const passingYear = parseIntCell(get("passingYear"), "passing year", 1950, 2035, errors);
  const age = parseIntCell(get("age"), "age", 1, 120, errors);
  const intakeYear = parseIntCell(get("intakeYear"), "intake year", 2020, 2045, errors);
  const callAttempts = parseIntCell(get("callAttempts"), "call attempts", 0, 10000, errors);
  const callbackAt = parseDateTimeCell(get("callbackAt"), "callback time", errors);
  const nextFollowUpAt = parseDateTimeCell(get("nextFollowUpAt"), "next follow-up time", errors);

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

  const strOpt = (k: string, max: number) => {
    const v = get(k);
    return v ? v.slice(0, max) : null;
  };

  return {
    rowNumber,
    fullName,
    companyName: verticalType === "EDUCATION" ? null : strOpt("companyName", 200),
    email,
    emailNorm,
    phone,
    phoneDigits,
    altPhone,
    altPhoneDigits,
    city: strOpt("city", 120),
    state: strOpt("state", 120),
    dob,
    guardianName: strOpt("guardianName", 150),
    guardianRelation: strOpt("guardianRelation", 60),
    guardianPhone,
    guardianPhoneDigits,
    guardianEmail,
    guardianEmailNorm,
    currentStatus: verticalType === "EDUCATION" ? strOpt("currentStatus", 80) : null,
    schoolCollege: verticalType === "EDUCATION" ? strOpt("schoolCollege", 200) : null,
    age: verticalType === "EDUCATION" ? age : null,
    lastQualification: strOpt("lastQualification", 120),
    boardUniversity: strOpt("boardUniversity", 150),
    passingYear,
    marksPercent: strOpt("marksPercent", 40),
    service: strOpt("service", 150),
    courseLevel: strOpt("courseLevel", 80),
    intakeYear,
    preferredCollege: strOpt("preferredCollege", 200),
    preferredCity: strOpt("preferredCity", 120),
    budget,
    designation: strOpt("designation", 120),
    industry: strOpt("industry", 120),
    companySize: strOpt("companySize", 60),
    requirement: strOpt("requirement", 5000),
    expectedValue,
    expectedCloseDate,
    clientAccount: strOpt("clientAccount", 200),
    preferredLanguage: strOpt("preferredLanguage", 80),
    callOutcome: strOpt("callOutcome", 80),
    callbackAt,
    callAttempts,
    nextFollowUpAt,
    source,
    medium: strOpt("medium", 120),
    campaign: strOpt("campaign", 150),
    status,
    customFields: cfResult.values,
    notes: strOpt("notes", 10000),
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
  altPhoneDigits: string | null;
  city: string | null;
  service: string | null;
  budget: string | null;
  source: (typeof LEAD_SOURCES)[number];
  medium?: string | null;
  campaign?: string | null;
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
    if (r.altPhoneDigits) phoneSet.add(r.altPhoneDigits);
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
    altPhoneDigits: leads.altPhoneDigits,
    city: leads.city,
    service: leads.service,
    budget: leads.budget,
    source: leads.source,
    status: leads.status,
    customFieldsJson: leads.customFieldsJson,
    notes: leads.notes,
  };

  const indexRow = (row: ExistingLeadSnapshot) => {
    if (row.emailNorm && !byEmail.has(row.emailNorm)) byEmail.set(row.emailNorm, row);
    if (row.phoneDigits && !byPhone.has(row.phoneDigits)) byPhone.set(row.phoneDigits, row);
    if (row.altPhoneDigits && !byPhone.has(row.altPhoneDigits)) byPhone.set(row.altPhoneDigits, row);
  };

  const emails = Array.from(emailSet);
  for (let i = 0; i < emails.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = emails.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rows = await db
      .select(selectCols)
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.emailNorm, chunk)));
    for (const row of rows) indexRow(row);
  }

  const phones = Array.from(phoneSet);
  for (let i = 0; i < phones.length; i += LOOKUP_CHUNK_SIZE) {
    const chunk = phones.slice(i, i + LOOKUP_CHUNK_SIZE);
    const rowsPrimary = await db
      .select(selectCols)
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.phoneDigits, chunk)));
    for (const row of rowsPrimary) indexRow(row);
    const rowsAlt = await db
      .select(selectCols)
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.altPhoneDigits, chunk)));
    for (const row of rowsAlt) indexRow(row);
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
  async generateTemplate(format: "csv" | "xlsx", verticalType: VerticalType = "SALES") {
    let headers: string[];
    let sampleRows: string[][];
    let fileStem = "origin-crm-leads-template";

    if (verticalType === "EDUCATION") {
      fileStem = "origin-crm-students-template";
      headers = [
        "Student Name",
        "Phone",
        "Alternate Phone",
        "Email",
        "City",
        "State",
        "Date of Birth",
        "Guardian Name",
        "Guardian Relation",
        "Guardian Phone",
        "Guardian Email",
        "Last Qualification",
        "Board/University",
        "Passing Year",
        "Marks",
        "Course",
        "Course Level",
        "Intake Year",
        "Preferred College",
        "Preferred City",
        "Budget",
        "Source",
        "Status",
        "Notes",
      ];
      sampleRows = [
        [
          "Aarav Sample",
          "+91 9876543210",
          "+91 9876500001",
          "aarav.sample@example.test",
          "Pune",
          "Maharashtra",
          "2004-05-12",
          "Rajesh Sample",
          "Father",
          "+91 9822000001",
          "rajesh.sample@example.test",
          "12th Science",
          "CBSE",
          "2023",
          "88%",
          "B.Tech",
          "UG",
          "2026",
          "Sample Engineering College",
          "Bengaluru",
          "400000",
          "WEBSITE",
          "NEW",
          "Fake sample row — student and guardian consent are never imported automatically",
        ],
      ];
    } else if (verticalType === "BPO") {
      fileStem = "origin-crm-bpo-leads-template";
      headers = [
        "Full Name",
        "Phone",
        "Alternate Phone",
        "Email",
        "City",
        "State",
        "Client Account",
        "Campaign",
        "Preferred Language",
        "Call Outcome",
        "Callback Time",
        "Call Attempts",
        "Source",
        "Status",
        "Notes",
      ];
      sampleRows = [
        [
          "Rohan Sample",
          "+91 9876500111",
          "",
          "rohan.sample@example.test",
          "Mumbai",
          "Maharashtra",
          "Demo FinTech",
          "Renewal Calls",
          "Hindi",
          "CALLBACK",
          "2026-12-30T15:00",
          "1",
          "OUTBOUND",
          "CONTACTED",
          "Fake sample row — consent is never imported automatically",
        ],
      ];
    } else {
      headers = [
        "Full Name",
        "Company Name",
        "Designation",
        "Industry",
        "Company Size",
        "Email",
        "Phone",
        "Alternate Phone",
        "City",
        "State",
        "Service",
        "Requirement",
        "Expected Value",
        "Expected Close Date",
        "Budget",
        "Source",
        "Status",
        "Notes",
      ];
      sampleRows = [
        [
          "Diya Sample",
          "Demo Studio Pvt Ltd",
          "Marketing Head",
          "Retail",
          "11-50",
          "diya.sample@example.test",
          "+91 9123456789",
          "",
          "Delhi",
          "Delhi",
          "SEO",
          "Monthly SEO retainer for e-commerce store",
          "120000",
          "2027-01-31",
          "100000",
          "REFERRAL",
          "CONTACTED",
          "Fake sample row — consent is never imported automatically",
        ],
      ];
    }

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
        fileName: `${fileStem}.xlsx`,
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
      fileName: `${fileStem}.csv`,
      contentType: "text/csv; charset=utf-8",
    };
  }

  async parseUpload(actor: CrmActor, buffer: Buffer, fileName: string) {
    await pruneExpiredInDb();
    const parsed = await parseUploadedFile(buffer, fileName);
    const [customFieldsRaw, verticalType] = await Promise.all([
      crmPhase1BService.listCustomFields(actor.workspaceId),
      getWorkspaceVertical(actor.workspaceId),
    ]);
    const customFields = customFieldsRaw.filter((f) => f.isActive);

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
      ...MAPPABLE_FIELDS_BY_VERTICAL[verticalType],
      ...customFields.map((cf) => `cf:${cf.fieldKey}`),
    ];

    return {
      uploadId: id,
      fileName: fileName.slice(0, 255),
      fileType: parsed.fileType,
      verticalType,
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

    const [stages, customFields, verticalType] = await Promise.all([
      crmPhase1BService.listLeadStages(actor.workspaceId),
      crmPhase1BService.listCustomFields(actor.workspaceId),
      getWorkspaceVertical(actor.workspaceId),
    ]);

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(
        raw,
        i + 2,
        headerIdx,
        mapping,
        stages,
        customFields,
        verticalType,
      ),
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
          (r.phoneDigits && byPhone.get(r.phoneDigits)) ||
          (r.altPhoneDigits && byPhone.get(r.altPhoneDigits));
        const dupInFile =
          (r.emailNorm && seenEmail.has(r.emailNorm)) ||
          (r.phoneDigits && seenPhone.has(r.phoneDigits)) ||
          (r.altPhoneDigits && seenPhone.has(r.altPhoneDigits));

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
        if (r.altPhoneDigits) seenPhone.add(r.altPhoneDigits);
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

    const [stages, customFields, assignRules, activeUserIds, verticalType] =
      await Promise.all([
        crmPhase1BService.listLeadStages(actor.workspaceId),
        crmPhase1BService.listCustomFields(actor.workspaceId),
        crmPhase1BService.listAssignmentRules(actor.workspaceId),
        crmPhase1BService.getActiveInternalUserIds(actor.workspaceId),
        getWorkspaceVertical(actor.workspaceId),
      ]);
    const preloadedRules = { rules: assignRules, activeUserIds };

    const headerIdx = new Map(session.headers.map((h, i) => [h, i]));
    const mappedRows = session.rows.map((raw, i) =>
      mapAndValidateRow(
        raw,
        i + 2,
        headerIdx,
        mapping,
        stages,
        customFields,
        verticalType,
      ),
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
          (r.phoneDigits ? byPhone.get(r.phoneDigits) : undefined) ||
          (r.altPhoneDigits ? byPhone.get(r.altPhoneDigits) : undefined);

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
          if (r.altPhone) {
            patch.altPhone = r.altPhone;
            patch.altPhoneDigits = r.altPhoneDigits;
          }
          if (r.city) patch.city = r.city;
          if (r.state) patch.state = r.state;
          if (r.dob) patch.dob = r.dob;
          if (r.guardianName) patch.guardianName = r.guardianName;
          if (r.guardianRelation) patch.guardianRelation = r.guardianRelation;
          if (r.guardianPhone) {
            patch.guardianPhone = r.guardianPhone;
            patch.guardianPhoneDigits = r.guardianPhoneDigits;
          }
          if (r.guardianEmail) {
            patch.guardianEmail = r.guardianEmail;
            patch.guardianEmailNorm = r.guardianEmailNorm;
          }
          if (r.currentStatus) patch.currentStatus = r.currentStatus;
          if (r.schoolCollege) patch.schoolCollege = r.schoolCollege;
          if (r.age !== null) patch.age = r.age;
          if (r.lastQualification) patch.lastQualification = r.lastQualification;
          if (r.boardUniversity) patch.boardUniversity = r.boardUniversity;
          if (r.passingYear !== null) patch.passingYear = r.passingYear;
          if (r.marksPercent) patch.marksPercent = r.marksPercent;
          if (r.service) patch.service = r.service;
          if (r.courseLevel) patch.courseLevel = r.courseLevel;
          if (r.intakeYear !== null) patch.intakeYear = r.intakeYear;
          if (r.preferredCollege) patch.preferredCollege = r.preferredCollege;
          if (r.preferredCity) patch.preferredCity = r.preferredCity;
          if (r.budget !== null) patch.budget = r.budget;
          if (r.designation) patch.designation = r.designation;
          if (r.industry) patch.industry = r.industry;
          if (r.companySize) patch.companySize = r.companySize;
          if (r.requirement) patch.requirement = r.requirement;
          if (r.expectedValue !== null) patch.expectedValue = r.expectedValue;
          if (r.expectedCloseDate) patch.expectedCloseDate = r.expectedCloseDate;
          if (r.clientAccount) patch.clientAccount = r.clientAccount;
          if (r.preferredLanguage) patch.preferredLanguage = r.preferredLanguage;
          if (r.callOutcome) patch.callOutcome = r.callOutcome;
          if (r.callbackAt) patch.callbackAt = r.callbackAt;
          if (r.callAttempts !== null) patch.callAttempts = r.callAttempts;
          if (r.nextFollowUpAt) patch.nextFollowUpAt = r.nextFollowUpAt;
          if (r.source) patch.source = r.source;
          if (r.medium) patch.medium = r.medium;
          if (r.campaign) patch.campaign = r.campaign;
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
            if (patch.altPhoneDigits) byPhone.set(patch.altPhoneDigits, existing);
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
          altPhone: r.altPhone,
          altPhoneDigits: r.altPhoneDigits,
          city: r.city,
          state: r.state,
          dob: r.dob,
          guardianName: r.guardianName,
          guardianRelation: r.guardianRelation,
          guardianPhone: r.guardianPhone,
          guardianPhoneDigits: r.guardianPhoneDigits,
          guardianEmail: r.guardianEmail,
          guardianEmailNorm: r.guardianEmailNorm,
          guardianConsentStatus: "UNKNOWN", // NEVER import guardian consent automatically
          currentStatus: r.currentStatus,
          schoolCollege: r.schoolCollege,
          age: r.age,
          lastQualification: r.lastQualification,
          boardUniversity: r.boardUniversity,
          passingYear: r.passingYear,
          marksPercent: r.marksPercent,
          service: r.service,
          courseLevel: r.courseLevel,
          intakeYear: r.intakeYear,
          preferredCollege: r.preferredCollege,
          preferredCity: r.preferredCity,
          budget: r.budget,
          designation: r.designation,
          industry: r.industry,
          companySize: r.companySize,
          requirement: r.requirement,
          expectedValue: r.expectedValue,
          expectedCloseDate: r.expectedCloseDate,
          clientAccount: r.clientAccount,
          preferredLanguage: r.preferredLanguage,
          callOutcome: r.callOutcome,
          callbackAt: r.callbackAt,
          callAttempts: r.callAttempts ?? 0,
          nextFollowUpAt: r.nextFollowUpAt,
          source: r.source ?? "OTHER",
          medium: r.medium,
          campaign: r.campaign,
          status: r.status ?? defaultStage,
          customFieldsJson:
            Object.keys(r.customFields).length > 0 ? r.customFields : null,
          consentStatus: "UNKNOWN", // NEVER import consent automatically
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
          altPhoneDigits: r.altPhoneDigits,
          city: r.city,
          service: r.service,
          budget: r.budget,
          source: r.source ?? "OTHER",
          medium: r.medium,
          campaign: r.campaign,
          status: r.status ?? defaultStage,
          customFieldsJson: insertRow.customFieldsJson,
          notes: r.notes,
        };
        if (r.emailNorm) byEmail.set(r.emailNorm, snap);
        if (r.phoneDigits) byPhone.set(r.phoneDigits, snap);
        if (r.altPhoneDigits) byPhone.set(r.altPhoneDigits, snap);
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
