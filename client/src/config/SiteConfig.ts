export interface PricingPlan {
  name: string;
  price: string;
  per?: string;
  desc?: string;
  features?: string[];
  cta?: string;
  hot?: boolean;
}

export const SITE_CONFIG = {
  brand: "Origin CRM",
  whatsapp: "7428633223", // country code + number, no + or spaces
  email: "hello@yourdomain.com",
  byline: "Built by Origin Creative Agency",
  formEndpoint: "", // Paste Formspree/Getform URL here; if empty, opens WhatsApp with details pre-filled
  plans: [] as PricingPlan[], // Add plans here when fixed pricing is ready
};

export const SECURITY_CONFIG = {
  email: "hello@yourdomain.com",
  hosting: "", // e.g. "Mumbai, India"
  backups: "", // e.g. "Daily backups, kept for 30 days"
  fullExport: "", // e.g. "Email us and we’ll send a full export of your workspace within 7 days."
};

export const LEGAL_CONFIG = {
  company: "", // e.g. "Origin Creative Agency Pvt. Ltd."
  address: "", // registered address
  email: "", // contact email for privacy and legal questions
  grievanceName: "", // person who handles privacy complaints
  grievanceEmail: "", // their email
  city: "", // e.g. "Gurugram"
  effective: "", // e.g. "1 December 2026"
  retention: "", // e.g. "12 months"
  hosting: "", // e.g. "India"
  formService: "", // e.g. "Formspree"
  exportWindow: "", // e.g. "30 days"
  liabilityCap: "", // e.g. "the fees you paid us in the 12 months before the claim"
};

export const LEGAL_LABELS: Record<keyof typeof LEGAL_CONFIG, string> = {
  company: "legal company name",
  address: "registered address",
  email: "contact email",
  grievanceName: "privacy contact person",
  grievanceEmail: "privacy contact email",
  city: "city for courts",
  effective: "effective date",
  retention: "how long demo requests are kept",
  hosting: "where data is stored",
  formService: "form service name",
  exportWindow: "export period after ending",
  liabilityCap: "liability limit",
};

export function getWhatsAppUrl(message: string): string {
  return `https://wa.me/${SITE_CONFIG.whatsapp}?text=${encodeURIComponent(message)}`;
}
