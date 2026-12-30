import { z } from "zod";

export const LEAD_SOURCES = [
  "WEBSITE",
  "FACEBOOK",
  "GOOGLE",
  "WALK_IN",
  "SOCIAL",
  "OFFLINE",
  "EVENT",
  "REFERRAL",
  "OUTBOUND",
  "OTHER",
] as const;

export const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "UNQUALIFIED",
  "CONVERTED",
] as const;

export const COMPANY_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE"] as const;

export const DEAL_STATUSES = ["OPEN", "WON", "LOST"] as const;

export const CRM_ACTIVITY_ENTITY_TYPES = [
  "LEAD",
  "COMPANY",
  "CONTACT",
  "DEAL",
] as const;

export const CRM_ACTIVITY_TYPES = [
  "NOTE",
  "CALL",
  "EMAIL",
  "MEETING",
  "STATUS_CHANGE",
] as const;

export const CRM_VISIBILITIES = ["INTERNAL", "CLIENT"] as const;

const emptyToNull = (val: unknown) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  }
  return val;
};

const optionalNullableString = (max: number) =>
  z.preprocess(emptyToNull, z.string().max(max).nullable().optional());

const optionalNullableEmail = z.preprocess(
  emptyToNull,
  z.string().email("Invalid email address").max(255).nullable().optional(),
);

const optionalNullableUrl = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(255)
    .refine(
      (v) => /^https?:\/\//i.test(v),
      "Website must start with http:// or https://",
    )
    .nullable()
    .optional(),
);

const optionalNullableUuid = z.preprocess(
  emptyToNull,
  z.string().min(1).max(36).nullable().optional(),
);

const optionalNullableMoney = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : val;
}, z.number().min(0, "Amount must be 0 or greater").max(999999999999.99).nullable().optional());

const optionalNullableDate = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .nullable()
    .optional(),
);

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code");

export const CONSENT_STATUSES = ["UNKNOWN", "GRANTED", "WITHDRAWN"] as const;
export const CONSENT_CHANNELS = ["CALL", "WHATSAPP", "EMAIL", "ALL"] as const;
export const VERTICAL_TYPES = ["EDUCATION", "SALES", "BPO"] as const;

export const updateSetupSchema = z.object({
  verticalType: z.enum(VERTICAL_TYPES),
  services: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  applyDefaultStages: z.boolean().optional(),
});

export const createConsentLogSchema = z.object({
  entityType: z.enum(["LEAD", "CONTACT"]),
  entityId: z.string().trim().min(1).max(36),
  channel: z.enum(CONSENT_CHANNELS),
  status: z.enum(["GRANTED", "WITHDRAWN"]),
  purpose: optionalNullableString(255),
  source: optionalNullableString(100),
  proofNote: optionalNullableString(2000),
});

const optionalNullableInt = (min: number, max: number) =>
  z.preprocess((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : val;
  }, z.number().int().min(min).max(max).nullable().optional());

const optionalNullableIsoTimestamp = z.preprocess(
  emptyToNull,
  z.string().min(1).max(40).nullable().optional(),
);

const leadVerticalFieldsShape = {
  altPhone: optionalNullableString(40),
  state: optionalNullableString(120),
  dob: optionalNullableDate,
  guardianName: optionalNullableString(150),
  guardianRelation: optionalNullableString(60),
  guardianPhone: optionalNullableString(40),
  guardianEmail: optionalNullableEmail,
  guardianConsentStatus: z.enum(CONSENT_STATUSES).optional(),
  currentStatus: optionalNullableString(80),
  schoolCollege: optionalNullableString(200),
  age: optionalNullableInt(1, 120),
  medium: optionalNullableString(120),
  campaign: optionalNullableString(150),
  lastQualification: optionalNullableString(120),
  boardUniversity: optionalNullableString(150),
  passingYear: optionalNullableInt(1950, 2035),
  marksPercent: optionalNullableString(40),
  courseLevel: optionalNullableString(80),
  intakeYear: optionalNullableInt(2020, 2045),
  preferredCollege: optionalNullableString(200),
  preferredCity: optionalNullableString(120),
  designation: optionalNullableString(120),
  industry: optionalNullableString(120),
  companySize: optionalNullableString(60),
  requirement: optionalNullableString(5000),
  expectedValue: optionalNullableMoney,
  expectedCloseDate: optionalNullableDate,
  clientAccount: optionalNullableString(200),
  preferredLanguage: optionalNullableString(80),
  callOutcome: optionalNullableString(80),
  callbackAt: optionalNullableIsoTimestamp,
  callAttempts: optionalNullableInt(0, 10000),
  nextFollowUpAt: optionalNullableIsoTimestamp,
};

export const createLeadSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required").max(150),
  companyName: optionalNullableString(200),
  email: optionalNullableEmail,
  phone: optionalNullableString(40),
  city: optionalNullableString(120),
  service: optionalNullableString(150),
  budget: optionalNullableMoney,
  source: z.enum(LEAD_SOURCES).default("OTHER"),
  status: z.string().trim().min(1).max(64).default("NEW"),
  customFields: z.record(z.string(), z.unknown()).nullable().optional(),
  consentStatus: z.enum(CONSENT_STATUSES).optional(),
  dndCall: z.boolean().optional(),
  dndWhatsapp: z.boolean().optional(),
  dndEmail: z.boolean().optional(),
  consentSource: optionalNullableString(100),
  notes: optionalNullableString(10000),
  ownerId: optionalNullableUuid,
  ...leadVerticalFieldsShape,
});

export const updateLeadSchema = z
  .object({
    fullName: z.string().trim().min(1).max(150).optional(),
    companyName: optionalNullableString(200),
    email: optionalNullableEmail,
    phone: optionalNullableString(40),
    city: optionalNullableString(120),
    service: optionalNullableString(150),
    budget: optionalNullableMoney,
    source: z.enum(LEAD_SOURCES).optional(),
    status: z.string().trim().min(1).max(64).optional(),
    customFields: z.record(z.string(), z.unknown()).nullable().optional(),
    consentStatus: z.enum(CONSENT_STATUSES).optional(),
    dndCall: z.boolean().optional(),
    dndWhatsapp: z.boolean().optional(),
    dndEmail: z.boolean().optional(),
    consentSource: optionalNullableString(100),
    notes: optionalNullableString(10000),
    ownerId: optionalNullableUuid,
    ...leadVerticalFieldsShape,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const convertLeadSchema = z.object({
  createCompany: z.boolean().default(true),
  existingCompanyId: optionalNullableUuid,
  companyName: optionalNullableString(200),
  createContact: z.boolean().default(true),
  createDeal: z.boolean().default(true),
  dealTitle: optionalNullableString(255),
  dealValue: optionalNullableMoney,
  dealCurrency: currencySchema.default("INR"),
  dealService: optionalNullableString(150),
  stageId: optionalNullableUuid,
  expectedCloseDate: optionalNullableDate,
});

export const createCompanySchema = z.object({
  name: z.string().trim().min(1, "Company name is required").max(200),
  industry: optionalNullableString(120),
  institutionType: optionalNullableString(80),
  gstNumber: optionalNullableString(32),
  city: optionalNullableString(120),
  state: optionalNullableString(120),
  coursesOffered: optionalNullableString(5000),
  contactPerson: optionalNullableString(150),
  website: optionalNullableUrl,
  phone: optionalNullableString(40),
  email: optionalNullableEmail,
  address: optionalNullableString(2000),
  status: z.enum(COMPANY_STATUSES).default("PROSPECT"),
  ownerId: optionalNullableUuid,
});

export const updateCompanySchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    industry: optionalNullableString(120),
    institutionType: optionalNullableString(80),
    gstNumber: optionalNullableString(32),
    city: optionalNullableString(120),
    state: optionalNullableString(120),
    coursesOffered: optionalNullableString(5000),
    contactPerson: optionalNullableString(150),
    website: optionalNullableUrl,
    phone: optionalNullableString(40),
    email: optionalNullableEmail,
    address: optionalNullableString(2000),
    status: z.enum(COMPANY_STATUSES).optional(),
    ownerId: optionalNullableUuid,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const createContactSchema = z.object({
  companyId: optionalNullableUuid,
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: optionalNullableString(100),
  email: optionalNullableEmail,
  phone: optionalNullableString(40),
  city: optionalNullableString(120),
  state: optionalNullableString(120),
  contactType: z.enum(["GENERAL", "STUDENT", "GUARDIAN"]).default("GENERAL"),
  relation: optionalNullableString(60),
  jobTitle: optionalNullableString(120),
  isPrimary: z.boolean().default(false),
  isClientVisible: z.boolean().default(false),
  consentStatus: z.enum(CONSENT_STATUSES).optional(),
  dndCall: z.boolean().optional(),
  dndWhatsapp: z.boolean().optional(),
  dndEmail: z.boolean().optional(),
  consentSource: optionalNullableString(100),
  ownerId: optionalNullableUuid,
});

export const updateContactSchema = z
  .object({
    companyId: optionalNullableUuid,
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: optionalNullableString(100),
    email: optionalNullableEmail,
    phone: optionalNullableString(40),
    city: optionalNullableString(120),
    state: optionalNullableString(120),
    contactType: z.enum(["GENERAL", "STUDENT", "GUARDIAN"]).optional(),
    relation: optionalNullableString(60),
    jobTitle: optionalNullableString(120),
    isPrimary: z.boolean().optional(),
    isClientVisible: z.boolean().optional(),
    consentStatus: z.enum(CONSENT_STATUSES).optional(),
    dndCall: z.boolean().optional(),
    dndWhatsapp: z.boolean().optional(),
    dndEmail: z.boolean().optional(),
    consentSource: optionalNullableString(100),
    ownerId: optionalNullableUuid,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const createPipelineStageSchema = z.object({
  name: z.string().trim().min(1, "Stage name is required").max(100),
  color: optionalNullableString(20),
  isWon: z.boolean().default(false),
  isLost: z.boolean().default(false),
  isActive: z.boolean().default(true),
  position: z.number().int().min(0).max(1000).optional(),
});

export const updatePipelineStageSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    color: optionalNullableString(20),
    isWon: z.boolean().optional(),
    isLost: z.boolean().optional(),
    isActive: z.boolean().optional(),
    position: z.number().int().min(0).max(1000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const reorderPipelineStagesSchema = z.object({
  stageIds: z.array(z.string().min(1).max(36)).min(1),
});

export const createDealSchema = z.object({
  title: z.string().trim().min(1, "Deal title is required").max(255),
  service: optionalNullableString(150),
  companyId: optionalNullableUuid,
  primaryContactId: optionalNullableUuid,
  stageId: z.string().trim().min(1, "Stage is required").max(36),
  value: z.preprocess((val) => {
    if (val === undefined || val === null || val === "") return 0;
    const n = Number(val);
    return Number.isFinite(n) ? n : val;
  }, z.number().min(0).max(999999999999.99)),
  currency: currencySchema.default("INR"),
  expectedCloseDate: optionalNullableDate,
  status: z.enum(DEAL_STATUSES).optional(),
  lostReason: optionalNullableString(2000),
  ownerId: optionalNullableUuid,
});

export const updateDealSchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    service: optionalNullableString(150),
    companyId: optionalNullableUuid,
    primaryContactId: optionalNullableUuid,
    stageId: z.string().trim().min(1).max(36).optional(),
    value: z
      .preprocess((val) => {
        if (val === undefined) return undefined;
        const n = Number(val);
        return Number.isFinite(n) ? n : val;
      }, z.number().min(0).max(999999999999.99))
      .optional(),
    currency: currencySchema.optional(),
    expectedCloseDate: optionalNullableDate,
    status: z.enum(DEAL_STATUSES).optional(),
    lostReason: optionalNullableString(2000),
    ownerId: optionalNullableUuid,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const moveDealSchema = z.object({
  stageId: z.string().trim().min(1).max(36),
  position: z.number().int().min(0).max(100000).default(0),
  lostReason: optionalNullableString(2000),
});

export const createFollowUpSchema = z.object({
  entityType: z.enum(CRM_ACTIVITY_ENTITY_TYPES),
  entityId: z.string().trim().min(1).max(36),
  title: z.string().trim().min(1, "Follow-up title is required").max(500),
  description: optionalNullableString(5000),
  dueDate: z.string().trim().min(1).optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  assigneeId: optionalNullableUuid,
});

export const createCrmActivitySchema = z.object({
  entityType: z.enum(CRM_ACTIVITY_ENTITY_TYPES),
  entityId: z.string().trim().min(1).max(36),
  type: z.enum(CRM_ACTIVITY_TYPES).default("NOTE"),
  subject: optionalNullableString(255),
  body: z.string().trim().min(1, "Note content is required").max(10000),
  visibility: z.enum(CRM_VISIBILITIES).default("INTERNAL"),
  occurredAt: z.string().datetime().optional(),
});

export const updateCrmActivitySchema = z
  .object({
    type: z.enum(CRM_ACTIVITY_TYPES).optional(),
    subject: optionalNullableString(255),
    body: z.string().trim().min(1).max(10000).optional(),
    visibility: z.enum(CRM_VISIBILITIES).optional(),
    occurredAt: z.string().datetime().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");
