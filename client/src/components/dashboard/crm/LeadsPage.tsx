import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  SearchInput,
  SurfaceCard,
  TableShell,
  responsiveDialogClass,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type CrmUserRef,
  type CustomFieldDef,
  type Lead,
  type LeadSource,
  type LeadStage,
} from "@/services/crm.service";
import {
  ConfirmDeleteDialog,
  LEAD_SOURCE_OPTIONS,
  LEAD_STATUS_OPTIONS,
  LeadSourceBadge,
  LeadStatusBadge,
  PaginationBar,
  formatMoney,
  formatShortDate,
} from "./crmUi";
import { CrmDndBadges } from "./CrmConsentPanel";
import { LeadImportDialog } from "./LeadImportDialog";
import { useCrmConfig } from "@/hooks/useCrmConfig";
import { useAuthStore } from "@/stores";

export interface LeadFormState {
  fullName: string;
  companyName: string;
  email: string;
  phone: string;
  altPhone: string;
  city: string;
  state: string;
  dob: string;
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianConsentStatus: "UNKNOWN" | "GRANTED" | "WITHDRAWN";
  lastQualification: string;
  boardUniversity: string;
  passingYear: string;
  marksPercent: string;
  service: string;
  courseLevel: string;
  intakeYear: string;
  preferredCollege: string;
  preferredCity: string;
  budget: string;
  designation: string;
  industry: string;
  companySize: string;
  requirement: string;
  expectedValue: string;
  expectedCloseDate: string;
  clientAccount: string;
  preferredLanguage: string;
  callOutcome: string;
  callbackAt: string;
  callAttempts: string;
  nextFollowUpAt: string;
  source: LeadSource;
  status: string;
  ownerId: string;
  notes: string;
  customFields: Record<string, string>;
}

const EMPTY_LEAD_FORM: LeadFormState = {
  fullName: "",
  companyName: "",
  email: "",
  phone: "",
  altPhone: "",
  city: "",
  state: "",
  dob: "",
  guardianName: "",
  guardianRelation: "",
  guardianPhone: "",
  guardianEmail: "",
  guardianConsentStatus: "UNKNOWN",
  lastQualification: "",
  boardUniversity: "",
  passingYear: "",
  marksPercent: "",
  service: "",
  courseLevel: "",
  intakeYear: "",
  preferredCollege: "",
  preferredCity: "",
  budget: "",
  designation: "",
  industry: "",
  companySize: "",
  requirement: "",
  expectedValue: "",
  expectedCloseDate: "",
  clientAccount: "",
  preferredLanguage: "",
  callOutcome: "",
  callbackAt: "",
  callAttempts: "0",
  nextFollowUpAt: "",
  source: "OTHER",
  status: "NEW",
  ownerId: "",
  notes: "",
  customFields: {},
};

function toDateTimeLocal(val?: string | null): string {
  if (!val) return "";
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function SectionHeading({ title }: { title: string }) {
  return (
    <h3 className="border-b border-border pb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {title}
    </h3>
  );
}

const GUARDIAN_CONSENT_OPTIONS = [
  { value: "UNKNOWN", label: "Unknown" },
  { value: "GRANTED", label: "Granted" },
  { value: "WITHDRAWN", label: "Withdrawn" },
] as const;

const CALL_OUTCOME_OPTIONS = [
  "CONNECTED",
  "NO_ANSWER",
  "BUSY",
  "CALLBACK",
  "INTERESTED",
  "NOT_INTERESTED",
  "WRONG_NUMBER",
  "CONVERTED",
];

const COURSE_LEVEL_OPTIONS = ["Certificate", "Diploma", "UG", "PG", "PhD", "Other"];

export function LeadFormDialog({
  open,
  onOpenChange,
  lead,
  owners,
  leadStages = [],
  customFields = [],
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead | null;
  owners: CrmUserRef[];
  leadStages?: LeadStage[];
  customFields?: CustomFieldDef[];
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState<LeadFormState>(EMPTY_LEAD_FORM);
  const [saving, setSaving] = useState(false);
  const { verticalType, services: verticalServices, terminology } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const isBpo = verticalType === "BPO";
  const isSales = verticalType === "SALES";

  useEffect(() => {
    if (!open) return;
    if (lead) {
      const cfRaw = (lead.customFieldsJson || {}) as Record<string, unknown>;
      const cfStr: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfRaw)) {
        if (v !== null && v !== undefined) cfStr[k] = String(v);
      }
      setForm({
        fullName: lead.fullName,
        companyName: lead.companyName || "",
        email: lead.email || "",
        phone: lead.phone || "",
        altPhone: lead.altPhone || "",
        city: lead.city || "",
        state: lead.state || "",
        dob: lead.dob || "",
        guardianName: lead.guardianName || "",
        guardianRelation: lead.guardianRelation || "",
        guardianPhone: lead.guardianPhone || "",
        guardianEmail: lead.guardianEmail || "",
        guardianConsentStatus: lead.guardianConsentStatus || "UNKNOWN",
        lastQualification: lead.lastQualification || "",
        boardUniversity: lead.boardUniversity || "",
        passingYear:
          lead.passingYear !== null && lead.passingYear !== undefined
            ? String(lead.passingYear)
            : "",
        marksPercent: lead.marksPercent || "",
        service: lead.service || "",
        courseLevel: lead.courseLevel || "",
        intakeYear:
          lead.intakeYear !== null && lead.intakeYear !== undefined
            ? String(lead.intakeYear)
            : "",
        preferredCollege: lead.preferredCollege || "",
        preferredCity: lead.preferredCity || "",
        budget:
          lead.budget !== undefined && lead.budget !== null
            ? String(lead.budget)
            : "",
        designation: lead.designation || "",
        industry: lead.industry || "",
        companySize: lead.companySize || "",
        requirement: lead.requirement || "",
        expectedValue:
          lead.expectedValue !== undefined && lead.expectedValue !== null
            ? String(lead.expectedValue)
            : "",
        expectedCloseDate: lead.expectedCloseDate || "",
        clientAccount: lead.clientAccount || "",
        preferredLanguage: lead.preferredLanguage || "",
        callOutcome: lead.callOutcome || "",
        callbackAt: toDateTimeLocal(lead.callbackAt),
        callAttempts:
          lead.callAttempts !== null && lead.callAttempts !== undefined
            ? String(lead.callAttempts)
            : "0",
        nextFollowUpAt: toDateTimeLocal(lead.nextFollowUpAt),
        source: lead.source,
        status: lead.status,
        ownerId: lead.ownerId || "",
        notes: lead.notes || "",
        customFields: cfStr,
      });
    } else {
      setForm({
        ...EMPTY_LEAD_FORM,
        status: leadStages.find((s) => s.isDefault)?.slug || "NEW",
      });
    }
  }, [open, lead, leadStages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      toast.error(isEdu ? "Student name is required." : "Full name is required.");
      return;
    }
    if (isEdu && !form.phone.trim()) {
      toast.error("Phone number is required for student enquiries.");
      return;
    }
    const budgetVal = form.budget.trim() ? Number(form.budget) : null;
    if (budgetVal !== null && (!Number.isFinite(budgetVal) || budgetVal < 0)) {
      toast.error("Enter a valid non-negative budget.");
      return;
    }
    const expectedVal = form.expectedValue.trim()
      ? Number(form.expectedValue)
      : null;
    if (
      expectedVal !== null &&
      (!Number.isFinite(expectedVal) || expectedVal < 0)
    ) {
      toast.error("Enter a valid expected value.");
      return;
    }
    setSaving(true);
    try {
      const payload: Partial<Lead> = {
        fullName: form.fullName.trim(),
        companyName: isEdu ? null : form.companyName.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        altPhone: form.altPhone.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        dob: form.dob.trim() || null,
        guardianName: form.guardianName.trim() || null,
        guardianRelation: form.guardianRelation.trim() || null,
        guardianPhone: form.guardianPhone.trim() || null,
        guardianEmail: form.guardianEmail.trim() || null,
        guardianConsentStatus: form.guardianConsentStatus,
        lastQualification: form.lastQualification.trim() || null,
        boardUniversity: form.boardUniversity.trim() || null,
        passingYear: form.passingYear.trim()
          ? parseInt(form.passingYear, 10)
          : null,
        marksPercent: form.marksPercent.trim() || null,
        service: form.service.trim() || null,
        courseLevel: form.courseLevel.trim() || null,
        intakeYear: form.intakeYear.trim()
          ? parseInt(form.intakeYear, 10)
          : null,
        preferredCollege: form.preferredCollege.trim() || null,
        preferredCity: form.preferredCity.trim() || null,
        budget: budgetVal,
        designation: form.designation.trim() || null,
        industry: form.industry.trim() || null,
        companySize: form.companySize.trim() || null,
        requirement: form.requirement.trim() || null,
        expectedValue: expectedVal,
        expectedCloseDate: form.expectedCloseDate.trim() || null,
        clientAccount: form.clientAccount.trim() || null,
        preferredLanguage: form.preferredLanguage.trim() || null,
        callOutcome: form.callOutcome.trim() || null,
        callbackAt: form.callbackAt ? new Date(form.callbackAt).toISOString() : null,
        callAttempts: form.callAttempts.trim()
          ? parseInt(form.callAttempts, 10)
          : 0,
        nextFollowUpAt: form.nextFollowUpAt
          ? new Date(form.nextFollowUpAt).toISOString()
          : null,
        source: form.source,
        status: form.status,
        ownerId: form.ownerId || undefined,
        notes: form.notes.trim() || null,
        ...(customFields.length > 0 ? { customFields: form.customFields } : {}),
      };
      if (lead) {
        await crmService.updateLead(lead.id, payload);
        toast.success(`${terminology.lead} updated.`);
      } else {
        await crmService.createLead(payload);
        toast.success(`${terminology.lead} created.`);
      }
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save lead."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-2xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>
            {lead ? `Edit ${terminology.lead}` : `New ${terminology.lead}`}
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {/* ==================== EDUCATION ==================== */}
            {isEdu && (
              <>
                <section className="space-y-3">
                  <SectionHeading title="Student" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Student Name *</Label>
                      <Input
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                        placeholder="e.g. Aarav Sample"
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Phone *</Label>
                      <Input
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        placeholder="+91 98..."
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Alternate Phone</Label>
                      <Input
                        value={form.altPhone}
                        onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Email</Label>
                      <Input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="student@example.com"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">City</Label>
                      <Input
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        placeholder="e.g. Pune"
                        maxLength={120}
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">State</Label>
                      <Input
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        placeholder="e.g. Maharashtra"
                        maxLength={120}
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Date of Birth</Label>
                      <Input
                        type="date"
                        value={form.dob}
                        onChange={(e) => setForm({ ...form, dob: e.target.value })}
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <SectionHeading title="Guardian" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Guardian Name</Label>
                      <Input
                        value={form.guardianName}
                        onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                        placeholder="Parent / guardian name"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Relation</Label>
                      <Input
                        value={form.guardianRelation}
                        onChange={(e) =>
                          setForm({ ...form, guardianRelation: e.target.value })
                        }
                        placeholder="e.g. Father, Mother"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Guardian Phone</Label>
                      <Input
                        value={form.guardianPhone}
                        onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Guardian Email</Label>
                      <Input
                        type="email"
                        value={form.guardianEmail}
                        onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
                        placeholder="guardian@example.com"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Guardian Consent</Label>
                      <Select
                        value={form.guardianConsentStatus}
                        onValueChange={(v) =>
                          setForm({
                            ...form,
                            guardianConsentStatus: v as "UNKNOWN" | "GRANTED" | "WITHDRAWN",
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {GUARDIAN_CONSENT_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <SectionHeading title="Academics" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Last Qualification</Label>
                      <Input
                        value={form.lastQualification}
                        onChange={(e) =>
                          setForm({ ...form, lastQualification: e.target.value })
                        }
                        placeholder="e.g. 12th Science, B.Sc"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Board / University</Label>
                      <Input
                        value={form.boardUniversity}
                        onChange={(e) =>
                          setForm({ ...form, boardUniversity: e.target.value })
                        }
                        placeholder="e.g. CBSE, Mumbai Univ"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Passing Year</Label>
                      <Input
                        type="number"
                        min={1950}
                        max={2035}
                        value={form.passingYear}
                        onChange={(e) => setForm({ ...form, passingYear: e.target.value })}
                        placeholder="e.g. 2025"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Marks / %</Label>
                      <Input
                        value={form.marksPercent}
                        onChange={(e) => setForm({ ...form, marksPercent: e.target.value })}
                        placeholder="e.g. 86% or 8.4 CGPA"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <SectionHeading title="Interest" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Course</Label>
                      <Input
                        list="crm-lead-service-options"
                        value={form.service}
                        onChange={(e) => setForm({ ...form, service: e.target.value })}
                        placeholder="Select or type course..."
                        maxLength={150}
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Level</Label>
                      <Select
                        value={form.courseLevel || "__empty__"}
                        onValueChange={(v) =>
                          setForm({ ...form, courseLevel: v === "__empty__" ? "" : v })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select level" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__empty__">— None —</SelectItem>
                          {COURSE_LEVEL_OPTIONS.map((lvl) => (
                            <SelectItem key={lvl} value={lvl}>
                              {lvl}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Intake Year</Label>
                      <Input
                        type="number"
                        min={2020}
                        max={2045}
                        value={form.intakeYear}
                        onChange={(e) => setForm({ ...form, intakeYear: e.target.value })}
                        placeholder="e.g. 2026"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Preferred College</Label>
                      <Input
                        value={form.preferredCollege}
                        onChange={(e) =>
                          setForm({ ...form, preferredCollege: e.target.value })
                        }
                        placeholder="Target institution"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Preferred City</Label>
                      <Input
                        value={form.preferredCity}
                        onChange={(e) =>
                          setForm({ ...form, preferredCity: e.target.value })
                        }
                        placeholder="e.g. Bengaluru"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">
                        Budget (INR · internal only)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.budget}
                        onChange={(e) => setForm({ ...form, budget: e.target.value })}
                        placeholder="e.g. 400000"
                      />
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* ==================== SALES ==================== */}
            {isSales && (
              <>
                <section className="space-y-3">
                  <SectionHeading title="Lead & Company" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Full Name *</Label>
                      <Input
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                        placeholder="e.g. Rohan Mehta"
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Company</Label>
                      <Input
                        value={form.companyName}
                        onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                        placeholder="e.g. Acme Studios"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Designation</Label>
                      <Input
                        value={form.designation}
                        onChange={(e) => setForm({ ...form, designation: e.target.value })}
                        placeholder="e.g. Marketing Head"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Industry</Label>
                      <Input
                        value={form.industry}
                        onChange={(e) => setForm({ ...form, industry: e.target.value })}
                        placeholder="e.g. Retail"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Company Size</Label>
                      <Input
                        value={form.companySize}
                        onChange={(e) => setForm({ ...form, companySize: e.target.value })}
                        placeholder="e.g. 11-50"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Email</Label>
                      <Input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="rohan@example.com"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Phone</Label>
                      <Input
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Alternate Phone</Label>
                      <Input
                        value={form.altPhone}
                        onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">City</Label>
                      <Input
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        placeholder="e.g. Delhi"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">State</Label>
                      <Input
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        placeholder="e.g. Delhi"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <SectionHeading title="Requirement & Value" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">{terminology.service}</Label>
                      <Input
                        list="crm-lead-service-options"
                        value={form.service}
                        onChange={(e) => setForm({ ...form, service: e.target.value })}
                        placeholder="Select or type..."
                        maxLength={150}
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">
                        Expected Value (INR)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.expectedValue}
                        onChange={(e) =>
                          setForm({ ...form, expectedValue: e.target.value })
                        }
                        placeholder="e.g. 120000"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Expected Close Date</Label>
                      <Input
                        type="date"
                        value={form.expectedCloseDate}
                        onChange={(e) =>
                          setForm({ ...form, expectedCloseDate: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">
                        Budget (INR · internal only)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.budget}
                        onChange={(e) => setForm({ ...form, budget: e.target.value })}
                        placeholder="e.g. 100000"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-1.5 block text-xs">Requirement</Label>
                      <Textarea
                        value={form.requirement}
                        onChange={(e) => setForm({ ...form, requirement: e.target.value })}
                        rows={2}
                        placeholder="Scope or problem to solve..."
                      />
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* ==================== BPO ==================== */}
            {isBpo && (
              <>
                <section className="space-y-3">
                  <SectionHeading title="Prospect & Campaign" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Full Name *</Label>
                      <Input
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                        placeholder="e.g. Rohan Sample"
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Phone</Label>
                      <Input
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Alternate Phone</Label>
                      <Input
                        value={form.altPhone}
                        onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                        placeholder="+91 98..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Email</Label>
                      <Input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="prospect@example.com"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Client Account</Label>
                      <Input
                        value={form.clientAccount}
                        onChange={(e) =>
                          setForm({ ...form, clientAccount: e.target.value })
                        }
                        placeholder="e.g. Demo FinTech"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Campaign</Label>
                      <Input
                        list="crm-lead-service-options"
                        value={form.service}
                        onChange={(e) => setForm({ ...form, service: e.target.value })}
                        placeholder="Select or type campaign..."
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Preferred Language</Label>
                      <Input
                        value={form.preferredLanguage}
                        onChange={(e) =>
                          setForm({ ...form, preferredLanguage: e.target.value })
                        }
                        placeholder="e.g. Hindi, English"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">City</Label>
                      <Input
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        placeholder="e.g. Mumbai"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">State</Label>
                      <Input
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        placeholder="e.g. Maharashtra"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <SectionHeading title="Call Status" />
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1.5 block text-xs">Call Outcome</Label>
                      <Select
                        value={form.callOutcome || "__empty__"}
                        onValueChange={(v) =>
                          setForm({ ...form, callOutcome: v === "__empty__" ? "" : v })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select outcome" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__empty__">— None —</SelectItem>
                          {CALL_OUTCOME_OPTIONS.map((o) => (
                            <SelectItem key={o} value={o}>
                              {o.replace(/_/g, " ")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="mb-1.5 block text-xs">Attempts</Label>
                      <Input
                        type="number"
                        min={0}
                        max={10000}
                        value={form.callAttempts}
                        onChange={(e) => setForm({ ...form, callAttempts: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-1.5 block text-xs">Callback Time</Label>
                      <Input
                        type="datetime-local"
                        value={form.callbackAt}
                        onChange={(e) => setForm({ ...form, callbackAt: e.target.value })}
                      />
                    </div>
                  </div>
                </section>
              </>
            )}

            {verticalServices.length > 0 && (
              <datalist id="crm-lead-service-options">
                {verticalServices.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            )}

            {/* ==================== FOLLOW-UP (SHARED) ==================== */}
            <section className="space-y-3">
              <SectionHeading title="Follow-up" />
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5 block text-xs">Source</Label>
                  <Select
                    value={form.source}
                    onValueChange={(v) => setForm({ ...form, source: v as LeadSource })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEAD_SOURCE_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">Status</Label>
                  <Select
                    value={form.status}
                    onValueChange={(v) => setForm({ ...form, status: v })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(leadStages.length > 0
                        ? leadStages
                            .filter((s) => s.isActive || s.slug === form.status)
                            .map((s) => ({ value: s.slug, label: s.label }))
                        : LEAD_STATUS_OPTIONS
                      ).map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">
                    {isEdu ? "Counsellor" : isBpo ? "Agent" : "Owner"}
                  </Label>
                  <Select
                    value={form.ownerId || "__default__"}
                    onValueChange={(v) =>
                      setForm({ ...form, ownerId: v === "__default__" ? "" : v })
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Assign to me" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">Assign to me</SelectItem>
                      {owners.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">Next Follow-up</Label>
                  <Input
                    type="datetime-local"
                    value={form.nextFollowUpAt}
                    onChange={(e) =>
                      setForm({ ...form, nextFollowUpAt: e.target.value })
                    }
                  />
                </div>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Summary Notes</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  rows={2}
                  placeholder="Initial enquiry context..."
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Consent &amp; DND preferences can be recorded in the detail panel after saving.
              </p>
            </section>

            {/* ==================== CUSTOM FIELDS (EXTRAS) ==================== */}
            {customFields.some((cf) => cf.isActive) && (
              <section className="space-y-3">
                <SectionHeading title="Additional Fields" />
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  {customFields
                    .filter((cf) => cf.isActive)
                    .map((cf) => (
                      <div key={cf.id}>
                        <Label className="mb-1.5 block text-xs">
                          {cf.label}
                          {cf.isRequired ? " *" : ""}
                        </Label>
                        {cf.fieldType === "DROPDOWN" ? (
                          <Select
                            value={form.customFields[cf.fieldKey] || "__empty__"}
                            onValueChange={(v) =>
                              setForm({
                                ...form,
                                customFields: {
                                  ...form.customFields,
                                  [cf.fieldKey]: v === "__empty__" ? "" : v,
                                },
                              })
                            }
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__empty__">— None —</SelectItem>
                              {cf.options.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {opt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            type={
                              cf.fieldType === "NUMBER"
                                ? "number"
                                : cf.fieldType === "DATE"
                                  ? "date"
                                  : "text"
                            }
                            required={cf.isRequired}
                            value={form.customFields[cf.fieldKey] || ""}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                customFields: {
                                  ...form.customFields,
                                  [cf.fieldKey]: e.target.value,
                                },
                              })
                            }
                          />
                        )}
                      </div>
                    ))}
                </div>
              </section>
            )}
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {lead ? "Save Changes" : `Create ${terminology.lead}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function LeadsPage() {
  const [items, setItems] = useState<Lead[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [leadStages, setLeadStages] = useState<LeadStage[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [customFilters, setCustomFilters] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [source, setSource] = useState("ALL");
  const [ownerId, setOwnerId] = useState("ALL");
  const [cityFilter, setCityFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [courseLevelFilter, setCourseLevelFilter] = useState("ALL");
  const [intakeYearFilter, setIntakeYearFilter] = useState("");
  const [callOutcomeFilter, setCallOutcomeFilter] = useState("ALL");
  const [languageFilter, setLanguageFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState<Lead | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const { verticalType, terminology } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const isBpo = verticalType === "BPO";

  const user = useAuthStore((s) => s.user);
  const canImport =
    user?.role === "Admin" ||
    user?.role === "Manager" ||
    Boolean(user?.permissions?.includes("crm_scope_all"));

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadOwners = useCallback(async () => {
    try {
      const [o, st, cf] = await Promise.all([
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
        crmService.listLeadStages().catch(() => [] as LeadStage[]),
        crmService.listCustomFields().catch(() => [] as CustomFieldDef[]),
      ]);
      setOwners(o);
      setLeadStages(st);
      setCustomFields(cf);
    } catch {
      // non-fatal
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cfParams: Record<string, string> = {};
      for (const [k, v] of Object.entries(customFilters)) {
        if (v && v !== "ALL") cfParams[`cf_${k}`] = v;
      }
      const res = await crmService.listLeads({
        search: debouncedSearch || undefined,
        status: status !== "ALL" ? status : undefined,
        source: source !== "ALL" ? source : undefined,
        ownerId: ownerId !== "ALL" ? ownerId : undefined,
        city: cityFilter.trim() || undefined,
        state: stateFilter.trim() || undefined,
        service: serviceFilter.trim() || undefined,
        courseLevel: courseLevelFilter !== "ALL" ? courseLevelFilter : undefined,
        intakeYear: intakeYearFilter.trim() || undefined,
        callOutcome: callOutcomeFilter !== "ALL" ? callOutcomeFilter : undefined,
        preferredLanguage: languageFilter.trim() || undefined,
        ...cfParams,
        page,
        pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load leads."));
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    status,
    source,
    ownerId,
    cityFilter,
    stateFilter,
    serviceFilter,
    courseLevelFilter,
    intakeYearFilter,
    callOutcomeFilter,
    languageFilter,
    customFilters,
    page,
  ]);

  useEffect(() => {
    void loadOwners();
  }, [loadOwners]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeFilters =
    (status !== "ALL" ? 1 : 0) +
    (source !== "ALL" ? 1 : 0) +
    (ownerId !== "ALL" ? 1 : 0) +
    (cityFilter.trim() ? 1 : 0) +
    (stateFilter.trim() ? 1 : 0) +
    (serviceFilter.trim() ? 1 : 0) +
    (courseLevelFilter !== "ALL" ? 1 : 0) +
    (intakeYearFilter.trim() ? 1 : 0) +
    (callOutcomeFilter !== "ALL" ? 1 : 0) +
    (languageFilter.trim() ? 1 : 0) +
    Object.values(customFilters).filter((v) => v && v !== "ALL").length +
    (search ? 1 : 0);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatus("ALL");
    setSource("ALL");
    setOwnerId("ALL");
    setCityFilter("");
    setStateFilter("");
    setServiceFilter("");
    setCourseLevelFilter("ALL");
    setIntakeYearFilter("");
    setCallOutcomeFilter("ALL");
    setLanguageFilter("");
    setCustomFilters({});
    setPage(1);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteLead(deleting.id);
      toast.success("Lead deleted.");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete lead."));
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <PageHeader
        title={isEdu ? terminology.leads : "Leads"}
        badge={total}
        description={
          isEdu
            ? "Track student enquiries, guardian details, and course interest."
            : isBpo
              ? "Manage prospect campaigns, call outcomes, and callbacks."
              : "Track inbound and outbound prospects before converting them into accounts."
        }
        actions={
          <>
            {canImport && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setImportOpen(true)}
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
              >
                <Upload className="h-4 w-4" />
                Import
              </Button>
            )}
            <Button
              type="button"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              New {terminology.lead}
            </Button>
          </>
        }
      />

      <FilterBar onClear={clearFilters} activeCount={activeFilters}>
        <div className="min-w-[200px] flex-1">
          <FilterField label="Search">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Name, company, city, service, email or phone..."
              ariaLabel="Search leads"
            />
          </FilterField>
        </div>
        <FilterField label="Status">
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[150px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              {(leadStages.length > 0
                ? leadStages.map((s) => ({
                    value: s.slug,
                    label: s.isActive ? s.label : `${s.label} (disabled)`,
                  }))
                : LEAD_STATUS_OPTIONS
              ).map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label="Source">
          <Select
            value={source}
            onValueChange={(v) => {
              setSource(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[150px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All sources</SelectItem>
              {LEAD_SOURCE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label={isEdu ? "Counsellor" : isBpo ? "Agent" : "Owner"}>
          <Select
            value={ownerId}
            onValueChange={(v) => {
              setOwnerId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[160px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All owners</SelectItem>
              {owners.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label="City">
          <Input
            value={cityFilter}
            onChange={(e) => {
              setCityFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter city..."
            className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[130px]"
          />
        </FilterField>
        <FilterField label="State">
          <Input
            value={stateFilter}
            onChange={(e) => {
              setStateFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter state..."
            className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[130px]"
          />
        </FilterField>
        <FilterField label={terminology.service}>
          <Input
            value={serviceFilter}
            onChange={(e) => {
              setServiceFilter(e.target.value);
              setPage(1);
            }}
            placeholder={`Filter ${terminology.service.toLowerCase()}...`}
            className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[140px]"
          />
        </FilterField>
        {isEdu && (
          <>
            <FilterField label="Level">
              <Select
                value={courseLevelFilter}
                onValueChange={(v) => {
                  setCourseLevelFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All levels</SelectItem>
                  {COURSE_LEVEL_OPTIONS.map((lvl) => (
                    <SelectItem key={lvl} value={lvl}>
                      {lvl}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
            <FilterField label="Intake">
              <Input
                type="number"
                value={intakeYearFilter}
                onChange={(e) => {
                  setIntakeYearFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="Year"
                className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[100px]"
              />
            </FilterField>
          </>
        )}
        {isBpo && (
          <>
            <FilterField label="Outcome">
              <Select
                value={callOutcomeFilter}
                onValueChange={(v) => {
                  setCallOutcomeFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[150px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All outcomes</SelectItem>
                  {CALL_OUTCOME_OPTIONS.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o.replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
            <FilterField label="Language">
              <Input
                value={languageFilter}
                onChange={(e) => {
                  setLanguageFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="e.g. Hindi"
                className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[120px]"
              />
            </FilterField>
          </>
        )}
        {customFields
          .filter((cf) => cf.isActive && cf.fieldType === "DROPDOWN")
          .map((cf) => (
            <FilterField key={cf.id} label={cf.label}>
              <Select
                value={customFilters[cf.fieldKey] || "ALL"}
                onValueChange={(v) => {
                  setCustomFilters((prev) => ({ ...prev, [cf.fieldKey]: v }));
                  setPage(1);
                }}
              >
                <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[150px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All</SelectItem>
                  {cf.options.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
          ))}
      </FilterBar>

      <SurfaceCard className="overflow-hidden">
        {loading ? (
          <LoadingState rows={5} variant="list" />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={UserPlus}
            title={activeFilters > 0 ? "No matching leads" : "No leads yet"}
            description={
              activeFilters > 0
                ? "Try clearing your search or filters."
                : "Add your first prospect to start tracking inquiries."
            }
            action={
              activeFilters > 0 ? (
                <Button variant="outline" onClick={clearFilters} className="cursor-pointer">
                  Clear filters
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    setEditing(null);
                    setDialogOpen(true);
                  }}
                  className="cursor-pointer gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  New Lead
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-border md:hidden">
              {items.map((lead) => (
                <div key={lead.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/dashboard/leads/${lead.id}`}
                        className="block truncate font-semibold text-foreground hover:text-primary"
                      >
                        {lead.fullName}
                      </Link>
                      {lead.companyName && (
                        <p className="truncate text-xs text-muted-foreground">
                          {lead.companyName}
                        </p>
                      )}
                    </div>
                    <LeadStatusBadge status={lead.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <LeadSourceBadge source={lead.source} />
                    {lead.email && <span className="truncate">{lead.email}</span>}
                    {lead.phone && <span>{lead.phone}</span>}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-muted-foreground">
                      {lead.owner?.name || "Unassigned"} · {formatShortDate(lead.createdAt)}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Edit lead"
                        onClick={() => {
                          setEditing(lead);
                          setDialogOpen(true);
                        }}
                        className="h-9 w-9 cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete lead"
                        onClick={() => setDeleting(lead)}
                        className="h-9 w-9 cursor-pointer hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block">
              <TableShell>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{isEdu ? "Student" : isBpo ? "Prospect" : "Lead"}</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>
                        {isEdu
                          ? "Course / Intake"
                          : isBpo
                            ? "Campaign / Outcome"
                            : "Requirement / Value"}
                      </TableHead>
                      <TableHead>{isBpo ? "Attempts" : "Location"}</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>{isEdu ? "Counsellor" : isBpo ? "Agent" : "Owner"}</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((lead) => (
                      <TableRow key={lead.id}>
                        <TableCell>
                          <Link
                            to={`/dashboard/leads/${lead.id}`}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {lead.fullName}
                          </Link>
                          {!isEdu && !isBpo && lead.companyName && (
                            <div className="text-xs text-muted-foreground">
                              {lead.companyName}
                              {lead.designation ? ` · ${lead.designation}` : ""}
                            </div>
                          )}
                          {isEdu && lead.guardianName && (
                            <div className="text-xs text-muted-foreground">
                              Guardian: {lead.guardianName}
                            </div>
                          )}
                          {isBpo && lead.clientAccount && (
                            <div className="text-xs text-muted-foreground">
                              {lead.clientAccount}
                            </div>
                          )}
                          {(lead.dndCall || lead.dndWhatsapp || lead.dndEmail || lead.consentStatus === "WITHDRAWN") && (
                            <div className="mt-1">
                              <CrmDndBadges
                                consentStatus={lead.consentStatus}
                                dndCall={lead.dndCall}
                                dndWhatsapp={lead.dndWhatsapp}
                                dndEmail={lead.dndEmail}
                              />
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div>{lead.phone || "—"}</div>
                          {lead.altPhone && <div>Alt: {lead.altPhone}</div>}
                          <div>{lead.email || ""}</div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {isEdu ? (
                            <>
                              <div className="text-foreground">{lead.service || "—"}</div>
                              <div>
                                {[lead.courseLevel, lead.intakeYear]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            </>
                          ) : isBpo ? (
                            <>
                              <div className="text-foreground">{lead.service || "—"}</div>
                              <div>{lead.callOutcome?.replace(/_/g, " ") || ""}</div>
                            </>
                          ) : (
                            <>
                              <div className="text-foreground">{lead.service || "—"}</div>
                              {(lead.expectedValue || lead.budget) && (
                                <div className="tabular-nums">
                                  {formatMoney(
                                    lead.expectedValue ?? lead.budget,
                                    "INR",
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {isBpo ? (
                            <span className="tabular-nums">
                              {lead.callAttempts ?? 0}
                            </span>
                          ) : (
                            <>
                              {[lead.city, lead.state].filter(Boolean).join(", ") || "—"}
                              {!isEdu && (
                                <div className="mt-1">
                                  <LeadSourceBadge source={lead.source} />
                                </div>
                              )}
                            </>
                          )}
                        </TableCell>
                        <TableCell>
                          <LeadStatusBadge status={lead.status} />
                        </TableCell>
                        <TableCell>
                          {lead.owner ? (
                            <div className="flex items-center gap-2 text-sm">
                              <UserAvatar
                                name={lead.owner.name}
                                avatar={lead.owner.avatar}
                                size="xs"
                              />
                              <span className="truncate">{lead.owner.name}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-muted-foreground">
                          {formatShortDate(lead.createdAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit lead"
                              onClick={() => {
                                setEditing(lead);
                                setDialogOpen(true);
                              }}
                              className="h-8 w-8 cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Delete lead"
                              onClick={() => setDeleting(lead)}
                              className="h-8 w-8 cursor-pointer hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableShell>
            </div>

            <PaginationBar
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
            />
          </>
        )}
      </SurfaceCard>

      <LeadImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={load}
      />

      <LeadFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        lead={editing}
        owners={owners}
        leadStages={leadStages}
        customFields={customFields}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete lead?"
        description={
          deleting
            ? `Are you sure you want to permanently delete "${deleting.fullName}" and all its notes?`
            : ""
        }
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
