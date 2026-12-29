import { z } from "zod";

export const LEAD_SOURCES = [
  "WEBSITE",
  "REFERRAL",
  "OUTBOUND",
  "SOCIAL",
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

export const CRM_ACTIVITY_ENTITY_TYPES = [
  "LEAD",
  "COMPANY",
  "CONTACT",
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

export const createLeadSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required").max(150),
  companyName: optionalNullableString(200),
  email: optionalNullableEmail,
  phone: optionalNullableString(40),
  source: z.enum(LEAD_SOURCES).default("OTHER"),
  status: z.enum(LEAD_STATUSES).default("NEW"),
  notes: optionalNullableString(10000),
  ownerId: optionalNullableUuid,
});

export const updateLeadSchema = z
  .object({
    fullName: z.string().trim().min(1).max(150).optional(),
    companyName: optionalNullableString(200),
    email: optionalNullableEmail,
    phone: optionalNullableString(40),
    source: z.enum(LEAD_SOURCES).optional(),
    status: z.enum(LEAD_STATUSES).optional(),
    notes: optionalNullableString(10000),
    ownerId: optionalNullableUuid,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

export const createCompanySchema = z.object({
  name: z.string().trim().min(1, "Company name is required").max(200),
  industry: optionalNullableString(120),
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
  jobTitle: optionalNullableString(120),
  isPrimary: z.boolean().default(false),
  isClientVisible: z.boolean().default(false),
  ownerId: optionalNullableUuid,
});

export const updateContactSchema = z
  .object({
    companyId: optionalNullableUuid,
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: optionalNullableString(100),
    email: optionalNullableEmail,
    phone: optionalNullableString(40),
    jobTitle: optionalNullableString(120),
    isPrimary: z.boolean().optional(),
    isClientVisible: z.boolean().optional(),
    ownerId: optionalNullableUuid,
  })
  .refine((v) => Object.keys(v).length > 0, "No fields provided to update");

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
