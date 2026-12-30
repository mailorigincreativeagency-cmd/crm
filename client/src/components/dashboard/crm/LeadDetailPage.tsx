import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRightLeft,
  Building2,
  CalendarClock,
  Loader2,
  Mail,
  MessageSquareText,
  Pencil,
  Phone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
  responsiveDialogClass,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type Company,
  type CrmUserRef,
  type CustomFieldDef,
  type Lead,
  type LeadStage,
  type PipelineStage,
} from "@/services/crm.service";
import { useAuthStore } from "@/stores";
import {
  ConfirmDeleteDialog,
  LEAD_STATUS_OPTIONS,
  LeadContactActions,
  LeadSourceBadge,
  LeadStatusBadge,
  formatDateTime,
  formatMoney,
} from "./crmUi";
import { LeadFormDialog } from "./LeadsPage";
import { CrmActivitiesTimeline } from "./CrmActivitiesTimeline";
import { CrmFollowUpsPanel } from "./CrmFollowUpsPanel";
import { CrmConsentPanel, CrmDndBadges } from "./CrmConsentPanel";
import { useCrmConfig } from "@/hooks/useCrmConfig";

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-foreground">{value || "—"}</dd>
    </div>
  );
}

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [lead, setLead] = useState<Lead | null>(null);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [leadStages, setLeadStages] = useState<LeadStage[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [eraseLoading, setEraseLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"details" | "timeline" | "notes" | "calls">("details");
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [quickUpdating, setQuickUpdating] = useState(false);

  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === "Admin";
  const { verticalType, terminology } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const isBpo = verticalType === "BPO";
  const isSales = verticalType === "SALES";

  // Convert Lead dialog state
  const [convertOpen, setConvertOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertForm, setConvertForm] = useState({
    createCompany: true,
    existingCompanyId: "",
    companyName: "",
    createContact: true,
    createDeal: true,
    dealTitle: "",
    dealService: "",
    dealValue: "",
    dealCurrency: "INR",
    stageId: "",
    expectedCloseDate: "",
  });

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [data, ownerList, compList, stageList, lsList, cfList] = await Promise.all([
        crmService.getLead(id),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
        crmService
          .listCompanies({ pageSize: 100 })
          .then((r) => r.items)
          .catch(() => [] as Company[]),
        crmService.listPipelineStages().catch(() => [] as PipelineStage[]),
        crmService.listLeadStages().catch(() => [] as LeadStage[]),
        crmService.listCustomFields().catch(() => [] as CustomFieldDef[]),
      ]);
      setLead(data);
      setOwners(ownerList);
      setCompanies(compList);
      setStages(stageList);
      setLeadStages(lsList);
      setCustomFields(cfList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Lead not found."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const openConvert = () => {
    if (!lead) return;
    setConvertForm({
      createCompany: !isEdu,
      existingCompanyId: "",
      companyName: isEdu ? "" : lead.companyName || `${lead.fullName}`,
      createContact: true,
      createDeal: stages.length > 0,
      dealTitle: lead.service
        ? `${lead.companyName || lead.fullName} — ${lead.service}`
        : `${lead.companyName || lead.fullName} ${terminology.deal}`,
      dealService: lead.service || "",
      dealValue:
        lead.expectedValue !== null && lead.expectedValue !== undefined
          ? String(lead.expectedValue)
          : lead.budget !== null && lead.budget !== undefined
            ? String(lead.budget)
            : "",
      dealCurrency: "INR",
      stageId: stages[0]?.id || "",
      expectedCloseDate: lead.expectedCloseDate || "",
    });
    setConvertOpen(true);
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;
    setConverting(true);
    try {
      const val = convertForm.dealValue.trim()
        ? Number(convertForm.dealValue)
        : null;
      const result = await crmService.convertLead(lead.id, {
        createCompany: convertForm.createCompany,
        existingCompanyId: convertForm.existingCompanyId || null,
        companyName: convertForm.companyName.trim() || null,
        createContact: convertForm.createContact,
        createDeal: convertForm.createDeal,
        dealTitle: convertForm.dealTitle.trim() || null,
        dealService: convertForm.dealService.trim() || null,
        dealValue: val !== null && Number.isFinite(val) ? val : null,
        dealCurrency: (convertForm.dealCurrency || "INR").toUpperCase(),
        stageId: convertForm.stageId || null,
        expectedCloseDate: convertForm.expectedCloseDate || null,
      });
      toast.success("Lead converted.");
      setConvertOpen(false);
      setLead(result.lead);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to convert lead."));
    } finally {
      setConverting(false);
    }
  };

  const handleDelete = async () => {
    if (!lead) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteLead(lead.id);
      toast.success("Lead deleted.");
      navigate("/dashboard/leads");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete lead."));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleErase = async () => {
    if (!lead) return;
    setEraseLoading(true);
    try {
      await crmService.erasePerson({
        entityType: "LEAD",
        entityId: lead.id,
        confirm: true,
        reason: "Admin privacy erasure",
      });
      toast.success("Person erased & anonymized.");
      setEraseOpen(false);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to erase person."));
    } finally {
      setEraseLoading(false);
    }
  };

  const handleQuickUpdate = async (patch: { status?: string; ownerId?: string }) => {
    if (!lead) return;
    setQuickUpdating(true);
    try {
      const updated = await crmService.updateLead(lead.id, patch);
      setLead(updated);
      setTimelineRefreshKey((k) => k + 1);
      toast.success(patch.status ? "Stage updated." : "Owner updated.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to update lead."));
    } finally {
      setQuickUpdating(false);
    }
  };

  if (loading) {
    return (
      <SurfaceCard>
        <LoadingState rows={4} variant="cards" />
      </SurfaceCard>
    );
  }

  if (error || !lead) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load lead"
          message={error || "Lead not found."}
          onRetry={() => void load()}
        />
      </SurfaceCard>
    );
  }

  const isConverted = lead.status === "CONVERTED" || Boolean(lead.convertedAt);

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <Link
        to="/dashboard/leads"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Leads
      </Link>

      <PageHeader
        title={lead.fullName}
        badge={<LeadStatusBadge status={lead.status} stages={leadStages} />}
        description={
          isEdu
            ? [lead.service, lead.intakeYear].filter(Boolean).join(" · ") ||
              "Student enquiry"
            : isBpo
              ? [lead.clientAccount, lead.service].filter(Boolean).join(" · ") ||
                "Prospect"
              : lead.companyName || "Individual prospect"
        }
        actions={
          <>
            {!isConverted && (
              <Button
                onClick={openConvert}
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
              >
                <ArrowRightLeft className="h-4 w-4" />
                Convert
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setEditOpen(true)}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Button>
            {isAdmin && lead.fullName !== "Erased Person" && (
              <Button
                variant="outline"
                onClick={() => setEraseOpen(true)}
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 border-rose-300 text-rose-700 hover:bg-rose-50 sm:min-h-[38px] sm:flex-none dark:border-rose-900 dark:hover:bg-rose-950/40"
              >
                Erase Person
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(true)}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 sm:min-h-[38px] sm:flex-none dark:border-rose-900 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </>
        }
      />

      {isConverted && (
        <SurfaceCard className="flex flex-wrap items-center gap-3 border-purple-200 bg-purple-50/60 p-3.5 text-sm dark:border-purple-900/60 dark:bg-purple-950/30">
          <span className="font-medium text-purple-900 dark:text-purple-200">
            Converted {lead.convertedAt ? `on ${formatDateTime(lead.convertedAt)}` : ""}
          </span>
          {lead.convertedCompanyId && (
            <Link
              to={`/dashboard/companies/${lead.convertedCompanyId}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              View Company
            </Link>
          )}
          {lead.convertedContactId && (
            <Link
              to={`/dashboard/contacts/${lead.convertedContactId}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              View Contact
            </Link>
          )}
          {lead.convertedDealId && (
            <Link
              to={`/dashboard/deals/${lead.convertedDealId}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              View Deal
            </Link>
          )}
        </SurfaceCard>
      )}

      {/* Summary Card */}
      <SurfaceCard className="p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4 md:items-center">
          <div>
            <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Stage
            </div>
            <Select
              value={lead.status}
              disabled={quickUpdating}
              onValueChange={(v) => void handleQuickUpdate({ status: v })}
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(leadStages.length > 0
                  ? leadStages
                      .filter((s) => s.isActive || s.slug === lead.status)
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
            <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {isEdu ? "Counsellor" : isBpo ? "Agent" : "Owner"}
            </div>
            <Select
              value={lead.ownerId || "__unassigned__"}
              disabled={quickUpdating}
              onValueChange={(v) => {
                if (v !== "__unassigned__") void handleQuickUpdate({ ownerId: v });
              }}
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue placeholder="Unassigned" />
              </SelectTrigger>
              <SelectContent>
                {!lead.ownerId && (
                  <SelectItem value="__unassigned__">Unassigned</SelectItem>
                )}
                {owners.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Next Follow-up
            </div>
            <div className="flex items-center gap-1.5 text-sm text-foreground">
              <CalendarClock className="h-4 w-4 text-muted-foreground" />
              <span>
                {lead.nextFollowUpAt
                  ? formatDateTime(lead.nextFollowUpAt)
                  : "Not scheduled"}
              </span>
            </div>
            {(lead.dndCall || lead.dndWhatsapp || lead.dndEmail || lead.consentStatus === "WITHDRAWN") && (
              <div className="mt-1.5">
                <CrmDndBadges
                  consentStatus={lead.consentStatus}
                  dndCall={lead.dndCall}
                  dndWhatsapp={lead.dndWhatsapp}
                  dndEmail={lead.dndEmail}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            <LeadContactActions
              phone={lead.phone}
              dndCall={lead.dndCall}
              dndWhatsapp={lead.dndWhatsapp}
              consentStatus={lead.consentStatus}
              showLabels
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveTab("calls")}
              className="h-9 cursor-pointer gap-1.5"
            >
              <Phone className="h-3.5 w-3.5" />
              Log Call
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveTab("notes")}
              className="h-9 cursor-pointer gap-1.5"
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Add Note
            </Button>
          </div>
        </div>
      </SurfaceCard>

      {/* Tabs: Details | Timeline | Notes | Call Logs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) =>
          setActiveTab(v as "details" | "timeline" | "notes" | "calls")
        }
        className="space-y-4"
      >
        <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="details" className="cursor-pointer">
            Details
          </TabsTrigger>
          <TabsTrigger value="timeline" className="cursor-pointer">
            Timeline
          </TabsTrigger>
          <TabsTrigger value="notes" className="cursor-pointer">
            Notes
          </TabsTrigger>
          <TabsTrigger value="calls" className="cursor-pointer">
            Call Logs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="mt-0">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              {isEdu && (
                <>
                  <SurfaceCard className="space-y-3 p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-foreground">Student</h2>
                    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                      <DetailRow label="Mobile" value={lead.phone} />
                      <DetailRow label="Alternate Mobile" value={lead.altPhone} />
                      <DetailRow label="Email" value={lead.email} />
                      <DetailRow
                        label="Age"
                        value={lead.age !== null && lead.age !== undefined ? String(lead.age) : null}
                      />
                      <DetailRow label="Date of Birth" value={lead.dob} />
                      <DetailRow label="State" value={lead.state} />
                      <DetailRow label="City" value={lead.city} />
                    </dl>
                  </SurfaceCard>
                  <SurfaceCard className="space-y-3 p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-foreground">Guardian</h2>
                    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                      <DetailRow label="Name" value={lead.guardianName} />
                      <DetailRow label="Relation" value={lead.guardianRelation} />
                      <DetailRow label="Phone" value={lead.guardianPhone} />
                      <DetailRow label="Email" value={lead.guardianEmail} />
                      <DetailRow
                        label="Consent"
                        value={lead.guardianConsentStatus || "UNKNOWN"}
                      />
                    </dl>
                  </SurfaceCard>
                  <SurfaceCard className="space-y-3 p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-foreground">Academics</h2>
                    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                      <DetailRow label="Current Status" value={lead.currentStatus} />
                      <DetailRow label="School / College" value={lead.schoolCollege} />
                      <DetailRow label="Last Qualification" value={lead.lastQualification} />
                      <DetailRow label="Board / University" value={lead.boardUniversity} />
                      <DetailRow
                        label="Passing Year"
                        value={lead.passingYear ? String(lead.passingYear) : null}
                      />
                      <DetailRow label="Marks / %" value={lead.marksPercent} />
                    </dl>
                  </SurfaceCard>
                  <SurfaceCard className="space-y-3 p-4 sm:p-5">
                    <h2 className="text-sm font-semibold text-foreground">Interest</h2>
                    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                      <DetailRow
                        label="Course of Interest"
                        value={
                          lead.service ? (
                            <Badge variant="secondary">{lead.service}</Badge>
                          ) : null
                        }
                      />
                      <DetailRow label="Level" value={lead.courseLevel} />
                      <DetailRow
                        label="Intake Year"
                        value={lead.intakeYear ? String(lead.intakeYear) : null}
                      />
                      <DetailRow label="Preferred College" value={lead.preferredCollege} />
                      <DetailRow label="Preferred City" value={lead.preferredCity} />
                      <DetailRow
                        label="Budget (internal)"
                        value={
                          lead.budget !== null &&
                          lead.budget !== undefined &&
                          lead.budget !== ""
                            ? formatMoney(lead.budget, "INR")
                            : null
                        }
                      />
                    </dl>
                  </SurfaceCard>
                </>
              )}

              {isSales && (
                <SurfaceCard className="space-y-4 p-4 sm:p-6">
                  <h2 className="text-base font-semibold text-foreground">Lead &amp; Company</h2>
                  <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">Company</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                        <span>{lead.companyName || "—"}</span>
                      </dd>
                    </div>
                    <DetailRow label="Designation" value={lead.designation} />
                    <DetailRow label="Industry" value={lead.industry} />
                    <DetailRow label="Company Size" value={lead.companySize} />
                    <div>
                      <dt className="text-xs text-muted-foreground">Email</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5 break-all">
                        <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span>{lead.email || "—"}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Mobile</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5">
                        <Phone className="h-4 w-4 text-muted-foreground" />
                        <span>{lead.phone || "—"}</span>
                      </dd>
                    </div>
                    {lead.altPhone && (
                      <DetailRow label="Alternate Mobile" value={lead.altPhone} />
                    )}
                    <DetailRow label="State" value={lead.state} />
                    <DetailRow label="City" value={lead.city} />
                    <DetailRow
                      label={terminology.service}
                      value={
                        lead.service ? <Badge variant="secondary">{lead.service}</Badge> : null
                      }
                    />
                    <DetailRow
                      label="Expected Value"
                      value={
                        lead.expectedValue !== null &&
                        lead.expectedValue !== undefined &&
                        lead.expectedValue !== ""
                          ? formatMoney(lead.expectedValue, "INR")
                          : null
                      }
                    />
                    <DetailRow label="Expected Close Date" value={lead.expectedCloseDate} />
                    <DetailRow
                      label="Budget (internal)"
                      value={
                        lead.budget !== null &&
                        lead.budget !== undefined &&
                        lead.budget !== ""
                          ? formatMoney(lead.budget, "INR")
                          : null
                      }
                    />
                    <div className="sm:col-span-2">
                      <DetailRow
                        label="Requirement"
                        value={
                          lead.requirement ? (
                            <span className="whitespace-pre-wrap">{lead.requirement}</span>
                          ) : null
                        }
                      />
                    </div>
                  </dl>
                </SurfaceCard>
              )}

              {isBpo && (
                <SurfaceCard className="space-y-4 p-4 sm:p-6">
                  <h2 className="text-base font-semibold text-foreground">
                    Prospect &amp; Call Status
                  </h2>
                  <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                    <DetailRow label="Mobile" value={lead.phone} />
                    <DetailRow label="Alternate Mobile" value={lead.altPhone} />
                    <DetailRow label="Email" value={lead.email} />
                    <DetailRow label="State" value={lead.state} />
                    <DetailRow label="City" value={lead.city} />
                    <DetailRow label="Client Account" value={lead.clientAccount} />
                    <DetailRow label="Campaign / Process" value={lead.service} />
                    <DetailRow label="Preferred Language" value={lead.preferredLanguage} />
                    <DetailRow
                      label="Call Outcome"
                      value={lead.callOutcome?.replace(/_/g, " ")}
                    />
                    <DetailRow
                      label="Attempts"
                      value={String(lead.callAttempts ?? 0)}
                    />
                    <DetailRow
                      label="Callback Time"
                      value={lead.callbackAt ? formatDateTime(lead.callbackAt) : null}
                    />
                  </dl>
                </SurfaceCard>
              )}

              <SurfaceCard className="space-y-3 p-4 sm:p-5">
                <h2 className="text-sm font-semibold text-foreground">
                  Attribution &amp; Notes
                </h2>
                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Source</dt>
                    <dd className="mt-1">
                      <LeadSourceBadge source={lead.source} />
                    </dd>
                  </div>
                  <DetailRow label="Medium" value={lead.medium} />
                  <DetailRow label="Campaign" value={lead.campaign} />
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {isEdu ? "Counsellor" : isBpo ? "Agent" : "Owner"}
                    </dt>
                    <dd className="mt-1">
                      {lead.owner ? (
                        <div className="flex items-center gap-2">
                          <UserAvatar
                            name={lead.owner.name}
                            avatar={lead.owner.avatar}
                            size="xs"
                          />
                          <span>{lead.owner.name}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Unassigned</span>
                      )}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Summary Notes</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap break-words text-foreground/85">
                      {lead.notes || "—"}
                    </dd>
                  </div>
                  {customFields
                    .filter((cf) => cf.isActive)
                    .map((cf) => {
                      const val = (lead.customFieldsJson as Record<string, unknown> | null)?.[cf.fieldKey];
                      if (val === undefined || val === null || val === "") return null;
                      return (
                        <div key={cf.id}>
                          <dt className="text-xs text-muted-foreground">{cf.label}</dt>
                          <dd className="mt-0.5 text-foreground">{String(val)}</dd>
                        </div>
                      );
                    })}
                  <div className="border-t border-border pt-3 text-xs text-muted-foreground sm:col-span-2">
                    <div>Created: {formatDateTime(lead.createdAt)}</div>
                    <div>Updated: {formatDateTime(lead.updatedAt)}</div>
                  </div>
                </dl>
              </SurfaceCard>
            </div>

            <div className="space-y-4">
              <CrmConsentPanel
                entityType="LEAD"
                entityId={lead.id}
                consentStatus={lead.consentStatus}
                dndCall={lead.dndCall}
                dndWhatsapp={lead.dndWhatsapp}
                dndEmail={lead.dndEmail}
                onUpdated={load}
              />

              <CrmFollowUpsPanel
                entityType="LEAD"
                entityId={lead.id}
                owners={owners}
                defaultAssigneeId={lead.ownerId}
              />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="timeline" className="mt-0">
          <CrmActivitiesTimeline
            entityType="LEAD"
            entityId={lead.id}
            title="Full Activity Timeline"
            externalRefreshKey={timelineRefreshKey}
            onActivityCreated={() => setTimelineRefreshKey((k) => k + 1)}
          />
        </TabsContent>

        <TabsContent value="notes" className="mt-0">
          <CrmActivitiesTimeline
            entityType="LEAD"
            entityId={lead.id}
            defaultType="NOTE"
            filterTypes={["NOTE"]}
            hideTypeSelector
            title="Notes"
            submitLabel="Add Note"
            placeholder="Write an internal note about this lead..."
            emptyTitle="No notes yet"
            emptyDescription="Add a note above to keep context for your team."
            externalRefreshKey={timelineRefreshKey}
            onActivityCreated={() => setTimelineRefreshKey((k) => k + 1)}
          />
        </TabsContent>

        <TabsContent value="calls" className="mt-0">
          <CrmActivitiesTimeline
            entityType="LEAD"
            entityId={lead.id}
            defaultType="CALL"
            filterTypes={["CALL"]}
            hideTypeSelector
            title="Call Logs"
            submitLabel="Log Call"
            placeholder="Log call summary, outcome, and next step..."
            emptyTitle="No calls logged yet"
            emptyDescription="Record your first call outcome above."
            externalRefreshKey={timelineRefreshKey}
            onActivityCreated={() => setTimelineRefreshKey((k) => k + 1)}
          />
        </TabsContent>
      </Tabs>

      {/* Convert Lead Dialog */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-xl")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Convert Lead</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={handleConvert}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              {isEdu ? (
                <p className="rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                  In Education mode, converting a student enquiry does not require or create a company. You can optionally link an existing institution below.
                </p>
              ) : null}
              <div className="space-y-3 rounded-lg border border-border p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox
                    checked={convertForm.createCompany}
                    onCheckedChange={(v) =>
                      setConvertForm({
                        ...convertForm,
                        createCompany: Boolean(v),
                      })
                    }
                  />
                  {isEdu
                    ? "Link to an existing Institution (optional)"
                    : "Create or link Company"}
                </label>
                {convertForm.createCompany && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1 block text-xs">
                        Existing {terminology.company} (optional)
                      </Label>
                      <Select
                        value={convertForm.existingCompanyId || "__new__"}
                        onValueChange={(v) =>
                          setConvertForm({
                            ...convertForm,
                            existingCompanyId: v === "__new__" ? "" : v,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__new__">
                            {isEdu ? "No institution" : "Create new company"}
                          </SelectItem>
                          {companies.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {!isEdu && !convertForm.existingCompanyId && (
                      <div>
                        <Label className="mb-1 block text-xs">
                          New Company Name
                        </Label>
                        <Input
                          value={convertForm.companyName}
                          onChange={(e) =>
                            setConvertForm({
                              ...convertForm,
                              companyName: e.target.value,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-3 text-sm font-medium">
                <Checkbox
                  checked={convertForm.createContact}
                  onCheckedChange={(v) =>
                    setConvertForm({
                      ...convertForm,
                      createContact: Boolean(v),
                    })
                  }
                />
                Create Contact from lead details
              </label>

              <div className="space-y-3 rounded-lg border border-border p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox
                    checked={convertForm.createDeal}
                    onCheckedChange={(v) =>
                      setConvertForm({
                        ...convertForm,
                        createDeal: Boolean(v),
                      })
                    }
                  />
                  Create Deal in Pipeline
                </label>
                {convertForm.createDeal && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label className="mb-1 block text-xs">Deal Title</Label>
                      <Input
                        value={convertForm.dealTitle}
                        onChange={(e) =>
                          setConvertForm({
                            ...convertForm,
                            dealTitle: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Pipeline Stage</Label>
                      <Select
                        value={convertForm.stageId}
                        onValueChange={(v) =>
                          setConvertForm({ ...convertForm, stageId: v })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Default stage" />
                        </SelectTrigger>
                        <SelectContent>
                          {stages.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Service</Label>
                      <Input
                        value={convertForm.dealService}
                        onChange={(e) =>
                          setConvertForm({
                            ...convertForm,
                            dealService: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Deal Value</Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={convertForm.dealValue}
                        onChange={(e) =>
                          setConvertForm({
                            ...convertForm,
                            dealValue: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Currency</Label>
                      <Input
                        value={convertForm.dealCurrency}
                        onChange={(e) =>
                          setConvertForm({
                            ...convertForm,
                            dealCurrency: e.target.value.toUpperCase(),
                          })
                        }
                        maxLength={3}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-1 block text-xs">
                        Expected Close Date
                      </Label>
                      <Input
                        type="date"
                        value={convertForm.expectedCloseDate}
                        onChange={(e) =>
                          setConvertForm({
                            ...convertForm,
                            expectedCloseDate: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConvertOpen(false)}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={converting}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                {converting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Convert Lead
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LeadFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        lead={lead}
        owners={owners}
        leadStages={leadStages}
        customFields={customFields}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={eraseOpen}
        onOpenChange={setEraseOpen}
        title="Erase & anonymize this person?"
        description="This permanently removes their name, email, phone, notes, custom fields, linked follow-up text, and matching activity/import error data. Only a PII-free erasure record is kept."
        confirmLabel="Erase Permanently"
        loading={eraseLoading}
        onConfirm={handleErase}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete lead?"
        description={`Are you sure you want to permanently delete "${lead.fullName}" and all its notes?`}
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
