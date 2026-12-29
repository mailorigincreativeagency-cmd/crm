export type VerticalType = "EDUCATION" | "SALES" | "BPO";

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

export interface VerticalStagePreset {
  name: string;
  color: string;
  isWon: boolean;
  isLost: boolean;
}

export interface VerticalPreset {
  type: VerticalType;
  label: string;
  description: string;
  terminology: VerticalTerminology;
  defaultStages: VerticalStagePreset[];
  defaultServices: string[];
}

export const VERTICAL_TYPES: VerticalType[] = ["EDUCATION", "SALES", "BPO"];

export const VERTICAL_PRESETS: Record<VerticalType, VerticalPreset> = {
  EDUCATION: {
    type: "EDUCATION",
    label: "Education & Counselling",
    description:
      "Student inquiries, counselling stages, institutions, courses, and admissions.",
    terminology: {
      leads: "Students",
      lead: "Student",
      companies: "Institutions",
      company: "Institution",
      contacts: "Guardians",
      contact: "Guardian",
      deals: "Applications",
      deal: "Application",
      pipeline: "Admissions Pipeline",
      service: "Course / Program",
      budget: "Fee Budget",
    },
    defaultStages: [
      { name: "New Inquiry", color: "#64748b", isWon: false, isLost: false },
      { name: "Counselling", color: "#3b82f6", isWon: false, isLost: false },
      { name: "Shortlisted", color: "#8b5cf6", isWon: false, isLost: false },
      { name: "Application Submitted", color: "#f59e0b", isWon: false, isLost: false },
      { name: "Enrolled", color: "#10b981", isWon: true, isLost: false },
      { name: "Dropped", color: "#ef4444", isWon: false, isLost: true },
    ],
    defaultServices: [
      "MBA",
      "B.Tech",
      "BBA",
      "MBBS Abroad",
      "MS Overseas",
      "IELTS / Test Prep",
      "Diploma / Certificate",
    ],
  },
  SALES: {
    type: "SALES",
    label: "Sales & Agency",
    description:
      "B2B leads, accounts, contacts, proposals, and deal pipeline.",
    terminology: {
      leads: "Leads",
      lead: "Lead",
      companies: "Companies",
      company: "Company",
      contacts: "Contacts",
      contact: "Contact",
      deals: "Deals",
      deal: "Deal",
      pipeline: "Pipeline",
      service: "Service",
      budget: "Budget",
    },
    defaultStages: [
      { name: "New", color: "#64748b", isWon: false, isLost: false },
      { name: "Qualified", color: "#3b82f6", isWon: false, isLost: false },
      { name: "Proposal", color: "#8b5cf6", isWon: false, isLost: false },
      { name: "Negotiation", color: "#f59e0b", isWon: false, isLost: false },
      { name: "Won", color: "#10b981", isWon: true, isLost: false },
      { name: "Lost", color: "#ef4444", isWon: false, isLost: true },
    ],
    defaultServices: [
      "Website Design & Development",
      "SEO",
      "Performance Marketing",
      "Social Media Management",
      "Branding",
      "Consulting",
      "Software Development",
    ],
  },
  BPO: {
    type: "BPO",
    label: "BPO & Call Centre",
    description:
      "High-volume outreach leads, client processes, queues, and conversions.",
    terminology: {
      leads: "Prospects",
      lead: "Prospect",
      companies: "Clients",
      company: "Client",
      contacts: "Contacts",
      contact: "Contact",
      deals: "Conversions",
      deal: "Conversion",
      pipeline: "Call Queue",
      service: "Campaign / Process",
      budget: "Ticket Value",
    },
    defaultStages: [
      { name: "Fresh", color: "#64748b", isWon: false, isLost: false },
      { name: "Attempted", color: "#3b82f6", isWon: false, isLost: false },
      { name: "Callback", color: "#8b5cf6", isWon: false, isLost: false },
      { name: "Verification", color: "#f59e0b", isWon: false, isLost: false },
      { name: "Closed Won", color: "#10b981", isWon: true, isLost: false },
      { name: "Not Interested", color: "#ef4444", isWon: false, isLost: true },
    ],
    defaultServices: [
      "Inbound Support",
      "Outbound Sales",
      "Lead Qualification",
      "Collections",
      "Appointment Setting",
      "Customer Retention",
    ],
  },
};

export function isValidVerticalType(v: unknown): v is VerticalType {
  return typeof v === "string" && (VERTICAL_TYPES as string[]).includes(v);
}

export function normalizeEmail(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  return cleaned ? cleaned.slice(0, 255) : null;
}

export function normalizePhoneDigits(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, "");
  return digits ? digits.slice(0, 20) : null;
}
