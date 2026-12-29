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
  city: string;
  service: string;
  budget: string;
  source: LeadSource;
  status: string;
  ownerId: string;
  notes: string;
  customFields: Record<string, string>;
}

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
  const [form, setForm] = useState<LeadFormState>({
    fullName: "",
    companyName: "",
    email: "",
    phone: "",
    city: "",
    service: "",
    budget: "",
    source: "OTHER",
    status: "NEW",
    ownerId: "",
    notes: "",
    customFields: {},
  });
  const [saving, setSaving] = useState(false);
  const { services: verticalServices, terminology } = useCrmConfig();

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
        city: lead.city || "",
        service: lead.service || "",
        budget:
          lead.budget !== undefined && lead.budget !== null
            ? String(lead.budget)
            : "",
        source: lead.source,
        status: lead.status,
        ownerId: lead.ownerId || "",
        notes: lead.notes || "",
        customFields: cfStr,
      });
    } else {
      setForm({
        fullName: "",
        companyName: "",
        email: "",
        phone: "",
        city: "",
        service: "",
        budget: "",
        source: "OTHER",
        status: leadStages.find((s) => s.isDefault)?.slug || "NEW",
        ownerId: "",
        notes: "",
        customFields: {},
      });
    }
  }, [open, lead, leadStages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      toast.error("Full name is required.");
      return;
    }
    const budgetVal = form.budget.trim() ? Number(form.budget) : null;
    if (budgetVal !== null && (!Number.isFinite(budgetVal) || budgetVal < 0)) {
      toast.error("Enter a valid non-negative budget.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        companyName: form.companyName.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        city: form.city.trim() || null,
        service: form.service.trim() || null,
        budget: budgetVal,
        source: form.source,
        status: form.status,
        ownerId: form.ownerId || undefined,
        notes: form.notes.trim() || null,
        ...(customFields.length > 0 ? { customFields: form.customFields } : {}),
      };
      if (lead) {
        await crmService.updateLead(lead.id, payload);
        toast.success("Lead updated.");
      } else {
        await crmService.createLead(payload);
        toast.success("Lead created.");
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
      <DialogContent className={responsiveDialogClass("sm:max-w-xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>{lead ? "Edit Lead" : "New Lead"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                <Label className="mb-1.5 block text-xs">Company Name</Label>
                <Input
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="e.g. Acme Studios"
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
                <Label className="mb-1.5 block text-xs">City</Label>
                <Input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="e.g. Delhi"
                  maxLength={120}
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">{terminology.service}</Label>
                <Input
                  list="crm-lead-service-options"
                  value={form.service}
                  onChange={(e) => setForm({ ...form, service: e.target.value })}
                  placeholder="Select or type..."
                  maxLength={150}
                />
                {verticalServices.length > 0 && (
                  <datalist id="crm-lead-service-options">
                    {verticalServices.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
              </div>
              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">
                  Estimated Budget (INR · internal only)
                </Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.budget}
                  onChange={(e) => setForm({ ...form, budget: e.target.value })}
                  placeholder="e.g. 50000"
                />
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
              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">Owner</Label>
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
            <div>
              <Label className="mb-1.5 block text-xs">Summary Notes</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={3}
                placeholder="Initial inquiry context..."
              />
            </div>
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
              {lead ? "Save Changes" : "Create Lead"}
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

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState<Lead | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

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
  }, [debouncedSearch, status, source, ownerId, customFilters, page]);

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
    Object.values(customFilters).filter((v) => v && v !== "ALL").length +
    (search ? 1 : 0);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatus("ALL");
    setSource("ALL");
    setOwnerId("ALL");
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
        title="Leads"
        badge={total}
        description="Track inbound and outbound prospects before converting them into accounts."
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
              New Lead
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
        <FilterField label="Owner">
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
                      <TableHead>Lead</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Owner</TableHead>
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
                          {lead.companyName && (
                            <div className="text-xs text-muted-foreground">
                              {lead.companyName}
                            </div>
                          )}
                          {(lead.city || lead.service || lead.budget) && (
                            <div className="text-xs text-muted-foreground">
                              {[
                                lead.city,
                                lead.service,
                                lead.budget !== null &&
                                lead.budget !== undefined &&
                                lead.budget !== ""
                                  ? formatMoney(lead.budget, "INR")
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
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
                          <div>{lead.email || "—"}</div>
                          <div>{lead.phone || ""}</div>
                        </TableCell>
                        <TableCell>
                          <LeadSourceBadge source={lead.source} />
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
