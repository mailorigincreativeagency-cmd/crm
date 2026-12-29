import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
  type Company,
  type CompanyStatus,
  type CrmUserRef,
} from "@/services/crm.service";
import {
  COMPANY_STATUS_OPTIONS,
  CompanyStatusBadge,
  ConfirmDeleteDialog,
  PaginationBar,
  formatShortDate,
} from "./crmUi";
import { useCrmConfig } from "@/hooks/useCrmConfig";

const INSTITUTION_TYPES = [
  "University",
  "College",
  "School",
  "Coaching Institute",
  "Training Center",
  "Other",
];

export function CompanyFormDialog({
  open,
  onOpenChange,
  company,
  owners,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company: Company | null;
  owners: CrmUserRef[];
  onSaved: () => void | Promise<void>;
}) {
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const [form, setForm] = useState({
    name: "",
    industry: "",
    institutionType: "",
    gstNumber: "",
    city: "",
    state: "",
    coursesOffered: "",
    contactPerson: "",
    website: "",
    phone: "",
    email: "",
    address: "",
    status: "PROSPECT" as CompanyStatus,
    ownerId: "",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (company) {
      setForm({
        name: company.name,
        industry: company.industry || "",
        institutionType: company.institutionType || "",
        gstNumber: company.gstNumber || "",
        city: company.city || "",
        state: company.state || "",
        coursesOffered: company.coursesOffered || "",
        contactPerson: company.contactPerson || "",
        website: company.website || "",
        phone: company.phone || "",
        email: company.email || "",
        address: company.address || "",
        status: company.status,
        ownerId: company.ownerId || "",
      });
    } else {
      setForm({
        name: "",
        industry: "",
        institutionType: "",
        gstNumber: "",
        city: "",
        state: "",
        coursesOffered: "",
        contactPerson: "",
        website: "",
        phone: "",
        email: "",
        address: "",
        status: "PROSPECT",
        ownerId: "",
      });
    }
  }, [open, company]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error(isEdu ? "Institution name is required." : "Company name is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        industry: form.industry.trim() || null,
        institutionType: form.institutionType.trim() || null,
        gstNumber: form.gstNumber.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        coursesOffered: form.coursesOffered.trim() || null,
        contactPerson: form.contactPerson.trim() || null,
        website: form.website.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        status: form.status,
        ownerId: form.ownerId || undefined,
      };
      if (company) {
        await crmService.updateCompany(company.id, payload);
        toast.success(isEdu ? "Institution updated." : "Company updated.");
      } else {
        await crmService.createCompany(payload);
        toast.success(isEdu ? "Institution created." : "Company created.");
      }
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save company."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>
            {company
              ? isEdu
                ? "Edit Institution"
                : "Edit Company"
              : isEdu
                ? "New Institution"
                : "New Company"}
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block text-xs">
                  {isEdu ? "Institution Name *" : "Company Name *"}
                </Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={isEdu ? "e.g. Sample Engineering College" : "e.g. Northstar Digital"}
                  required
                />
              </div>
              {isEdu ? (
                <div>
                  <Label className="mb-1.5 block text-xs">Institution Type</Label>
                  <Select
                    value={form.institutionType || "__empty__"}
                    onValueChange={(v) =>
                      setForm({ ...form, institutionType: v === "__empty__" ? "" : v })
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__empty__">— None —</SelectItem>
                      {INSTITUTION_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div>
                  <Label className="mb-1.5 block text-xs">Industry</Label>
                  <Input
                    value={form.industry}
                    onChange={(e) => setForm({ ...form, industry: e.target.value })}
                    placeholder="e.g. E-commerce"
                  />
                </div>
              )}
              {isEdu ? (
                <div>
                  <Label className="mb-1.5 block text-xs">Contact Person</Label>
                  <Input
                    value={form.contactPerson}
                    onChange={(e) =>
                      setForm({ ...form, contactPerson: e.target.value })
                    }
                    placeholder="e.g. Admissions Head"
                  />
                </div>
              ) : (
                <div>
                  <Label className="mb-1.5 block text-xs">GST Number</Label>
                  <Input
                    value={form.gstNumber}
                    onChange={(e) =>
                      setForm({ ...form, gstNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. 27AAPFU0939F1ZV"
                    maxLength={32}
                  />
                </div>
              )}
              <div>
                <Label className="mb-1.5 block text-xs">City</Label>
                <Input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="e.g. Mumbai"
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
                <Label className="mb-1.5 block text-xs">Email</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder={isEdu ? "admissions@college.edu" : "hello@company.com"}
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
                <Label className="mb-1.5 block text-xs">Website</Label>
                <Input
                  type="url"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as CompanyStatus })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMPANY_STATUS_OPTIONS.map((o) => (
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
            </div>
            {isEdu && (
              <div>
                <Label className="mb-1.5 block text-xs">Courses Offered</Label>
                <Textarea
                  value={form.coursesOffered}
                  onChange={(e) =>
                    setForm({ ...form, coursesOffered: e.target.value })
                  }
                  rows={2}
                  placeholder="e.g. B.Tech, MBA, BCA, MCA"
                />
              </div>
            )}
            <div>
              <Label className="mb-1.5 block text-xs">Address</Label>
              <Textarea
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                rows={2}
                placeholder="City, state, postal code..."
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
              {company
                ? "Save Changes"
                : isEdu
                  ? "Create Institution"
                  : "Create Company"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function CompaniesPage() {
  const [items, setItems] = useState<Company[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [ownerId, setOwnerId] = useState("ALL");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [deleting, setDeleting] = useState<Company | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    void crmService.listOwners().then(setOwners).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await crmService.listCompanies({
        search: debouncedSearch || undefined,
        status: status !== "ALL" ? status : undefined,
        ownerId: ownerId !== "ALL" ? ownerId : undefined,
        page,
        pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load companies."));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, status, ownerId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeFilters =
    (status !== "ALL" ? 1 : 0) +
    (ownerId !== "ALL" ? 1 : 0) +
    (search ? 1 : 0);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatus("ALL");
    setOwnerId("ALL");
    setPage(1);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteCompany(deleting.id);
      toast.success("Company deleted.");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete company."));
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <PageHeader
        title={isEdu ? "Institutions" : "Companies"}
        badge={total}
        description={
          isEdu
            ? "Manage partner colleges, universities, schools, and courses offered."
            : "Manage client accounts and prospects."
        }
        actions={
          <Button
            type="button"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
            className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[38px] sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            {isEdu ? "New Institution" : "New Company"}
          </Button>
        }
      />

      <FilterBar onClear={clearFilters} activeCount={activeFilters}>
        <div className="min-w-[200px] flex-1">
          <FilterField label="Search">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Name, industry, GST, city, email or phone..."
              ariaLabel="Search companies"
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
              {COMPANY_STATUS_OPTIONS.map((o) => (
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
      </FilterBar>

      <SurfaceCard className="overflow-hidden">
        {loading ? (
          <LoadingState rows={5} variant="list" />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={activeFilters > 0 ? "No matching companies" : "No companies yet"}
            description={
              activeFilters > 0
                ? "Try clearing your search or filters."
                : "Create your first client or prospect company."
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
                  New Company
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-border md:hidden">
              {items.map((company) => (
                <div key={company.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/dashboard/companies/${company.id}`}
                        className="block truncate font-semibold text-foreground hover:text-primary"
                      >
                        {company.name}
                      </Link>
                      {company.industry && (
                        <p className="truncate text-xs text-muted-foreground">
                          {company.industry}
                        </p>
                      )}
                    </div>
                    <CompanyStatusBadge status={company.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>{company.contactCount} contacts</span>
                    {company.clientUserCount > 0 && (
                      <span className="font-medium text-amber-700 dark:text-amber-300">
                        {company.clientUserCount} client login(s)
                      </span>
                    )}
                    {company.email && <span className="truncate">{company.email}</span>}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-muted-foreground">
                      {company.owner?.name || "Unassigned"} · {formatShortDate(company.createdAt)}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Edit company"
                        onClick={() => {
                          setEditing(company);
                          setDialogOpen(true);
                        }}
                        className="h-9 w-9 cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete company"
                        onClick={() => setDeleting(company)}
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
                      <TableHead>{isEdu ? "Institution" : "Company"}</TableHead>
                      <TableHead>Contact Info</TableHead>
                      <TableHead>{isEdu ? "Students/Guardians" : "Contacts"}</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((company) => (
                      <TableRow key={company.id}>
                        <TableCell>
                          <Link
                            to={`/dashboard/companies/${company.id}`}
                            className="font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {company.name}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            {[
                              isEdu ? company.institutionType : company.industry,
                              company.city,
                              company.state,
                              !isEdu && company.gstNumber && `GST: ${company.gstNumber}`,
                            ]
                              .filter(Boolean)
                              .join(" · ") || ""}
                          </div>
                          {isEdu && company.coursesOffered && (
                            <div className="truncate text-xs text-muted-foreground">
                              Courses: {company.coursesOffered}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div>{company.email || "—"}</div>
                          <div>{company.phone || ""}</div>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          <div>{company.contactCount}</div>
                          {company.clientUserCount > 0 && (
                            <div className="text-amber-700 dark:text-amber-300">
                              {company.clientUserCount} client user(s)
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <CompanyStatusBadge status={company.status} />
                        </TableCell>
                        <TableCell>
                          {company.owner ? (
                            <div className="flex items-center gap-2 text-sm">
                              <UserAvatar
                                name={company.owner.name}
                                avatar={company.owner.avatar}
                                size="xs"
                              />
                              <span className="truncate">{company.owner.name}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-muted-foreground">
                          {formatShortDate(company.createdAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit company"
                              onClick={() => {
                                setEditing(company);
                                setDialogOpen(true);
                              }}
                              className="h-8 w-8 cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Delete company"
                              onClick={() => setDeleting(company)}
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

      <CompanyFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        company={editing}
        owners={owners}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={
          deleting && deleting.clientUserCount > 0
            ? "Cannot delete company"
            : "Delete company?"
        }
        description={
          deleting
            ? deleting.clientUserCount > 0
              ? `"${deleting.name}" has ${deleting.clientUserCount} linked client user account(s). Reassign or remove them before deleting this company.`
              : `Are you sure you want to permanently delete "${deleting.name}" and its notes? Linked contacts will stay without a company.`
            : ""
        }
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
