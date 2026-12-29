import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  type Contact,
  type ContactType,
  type CrmCompanyRef,
  type CrmUserRef,
} from "@/services/crm.service";
import {
  ConfirmDeleteDialog,
  PaginationBar,
  formatShortDate,
} from "./crmUi";
import { useCrmConfig } from "@/hooks/useCrmConfig";

const CONTACT_TYPE_OPTIONS: Array<{ value: ContactType; label: string }> = [
  { value: "STUDENT", label: "Student" },
  { value: "GUARDIAN", label: "Guardian" },
  { value: "GENERAL", label: "General" },
];

export function ContactFormDialog({
  open,
  onOpenChange,
  contact,
  defaultCompanyId,
  companies,
  owners,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: Contact | null;
  defaultCompanyId?: string;
  companies: Array<CrmCompanyRef | Company>;
  owners: CrmUserRef[];
  onSaved: () => void | Promise<void>;
}) {
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    companyId: "",
    email: "",
    phone: "",
    city: "",
    state: "",
    contactType: "GENERAL" as ContactType,
    relation: "",
    jobTitle: "",
    isPrimary: false,
    isClientVisible: false,
    ownerId: "",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (contact) {
      setForm({
        firstName: contact.firstName,
        lastName: contact.lastName || "",
        companyId: contact.companyId || "",
        email: contact.email || "",
        phone: contact.phone || "",
        city: contact.city || "",
        state: contact.state || "",
        contactType: contact.contactType || "GENERAL",
        relation: contact.relation || "",
        jobTitle: contact.jobTitle || "",
        isPrimary: contact.isPrimary,
        isClientVisible: contact.isClientVisible,
        ownerId: contact.ownerId || "",
      });
    } else {
      setForm({
        firstName: "",
        lastName: "",
        companyId: defaultCompanyId || "",
        email: "",
        phone: "",
        city: "",
        state: "",
        contactType: isEdu ? "STUDENT" : "GENERAL",
        relation: "",
        jobTitle: "",
        isPrimary: false,
        isClientVisible: false,
        ownerId: "",
      });
    }
  }, [open, contact, defaultCompanyId, isEdu]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim()) {
      toast.error("First name is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim() || null,
        companyId: form.companyId || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        contactType: form.contactType,
        relation: form.relation.trim() || null,
        jobTitle: form.jobTitle.trim() || null,
        isPrimary: form.isPrimary,
        isClientVisible: form.isClientVisible,
        ownerId: form.ownerId || undefined,
      };
      if (contact) {
        await crmService.updateContact(contact.id, payload);
        toast.success("Contact updated.");
      } else {
        await crmService.createContact(payload);
        toast.success("Contact created.");
      }
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save contact."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>{contact ? "Edit Contact" : "New Contact"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block text-xs">First Name *</Label>
                <Input
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  placeholder="e.g. Priya"
                  required
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Last Name</Label>
                <Input
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  placeholder="e.g. Sharma"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Email</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="priya@company.com"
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
                  placeholder="e.g. Bengaluru"
                  maxLength={120}
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">State</Label>
                <Input
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  placeholder="e.g. Karnataka"
                  maxLength={120}
                />
              </div>
              {isEdu ? (
                <>
                  <div>
                    <Label className="mb-1.5 block text-xs">Type</Label>
                    <Select
                      value={form.contactType}
                      onValueChange={(v) =>
                        setForm({ ...form, contactType: v as ContactType })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CONTACT_TYPE_OPTIONS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-xs">Relation (if Guardian)</Label>
                    <Input
                      value={form.relation}
                      onChange={(e) => setForm({ ...form, relation: e.target.value })}
                      placeholder="e.g. Father, Mother"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <Label className="mb-1.5 block text-xs">Job Title</Label>
                  <Input
                    value={form.jobTitle}
                    onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                    placeholder="e.g. Marketing Head"
                  />
                </div>
              )}
              <div>
                <Label className="mb-1.5 block text-xs">
                  {isEdu ? "Institution (optional)" : "Company"}
                </Label>
                <Select
                  value={form.companyId || "__none__"}
                  onValueChange={(v) =>
                    setForm({ ...form, companyId: v === "__none__" ? "" : v })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      {isEdu ? "No institution" : "No company"}
                    </SelectItem>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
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
            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:gap-5">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={form.isPrimary}
                  onCheckedChange={(v) => setForm({ ...form, isPrimary: Boolean(v) })}
                />
                Primary contact
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={form.isClientVisible}
                  onCheckedChange={(v) =>
                    setForm({ ...form, isClientVisible: Boolean(v) })
                  }
                />
                Visible in future client portal
              </label>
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
              {contact ? "Save Changes" : "Create Contact"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ContactsPage() {
  const [items, setItems] = useState<Contact[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [companyId, setCompanyId] = useState("ALL");
  const [contactType, setContactType] = useState("ALL");
  const [ownerId, setOwnerId] = useState("ALL");
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState<Contact | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    void crmService.listOwners().then(setOwners).catch(() => {});
    void crmService
      .listCompanies({ pageSize: 100 })
      .then((r) => setCompanies(r.items))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await crmService.listContacts({
        search: debouncedSearch || undefined,
        companyId: companyId !== "ALL" ? companyId : undefined,
        contactType: contactType !== "ALL" ? contactType : undefined,
        ownerId: ownerId !== "ALL" ? ownerId : undefined,
        page,
        pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load contacts."));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, companyId, contactType, ownerId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeFilters =
    (companyId !== "ALL" ? 1 : 0) +
    (contactType !== "ALL" ? 1 : 0) +
    (ownerId !== "ALL" ? 1 : 0) +
    (search ? 1 : 0);

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setCompanyId("ALL");
    setContactType("ALL");
    setOwnerId("ALL");
    setPage(1);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteContact(deleting.id);
      toast.success("Contact deleted.");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete contact."));
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <PageHeader
        title={isEdu ? "Students & Guardians" : "Contacts"}
        badge={total}
        description={
          isEdu
            ? "Student and parent/guardian contact records."
            : "People connected to your companies and accounts."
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
            {isEdu ? "New Student / Guardian" : "New Contact"}
          </Button>
        }
      />

      <FilterBar onClear={clearFilters} activeCount={activeFilters}>
        <div className="min-w-[200px] flex-1">
          <FilterField label="Search">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Name, email, phone, city or relation..."
              ariaLabel="Search contacts"
            />
          </FilterField>
        </div>
        {isEdu && (
          <FilterField label="Type">
            <Select
              value={contactType}
              onValueChange={(v) => {
                setContactType(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All types</SelectItem>
                {CONTACT_TYPE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>
        )}
        <FilterField label={isEdu ? "Institution" : "Company"}>
          <Select
            value={companyId}
            onValueChange={(v) => {
              setCompanyId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All companies</SelectItem>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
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
            icon={Users}
            title={activeFilters > 0 ? "No matching contacts" : "No contacts yet"}
            description={
              activeFilters > 0
                ? "Try clearing your search or filters."
                : "Add your first contact to keep key people organized."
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
                  New Contact
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-border md:hidden">
              {items.map((contact) => {
                const fullName = [contact.firstName, contact.lastName]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <div key={contact.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/dashboard/contacts/${contact.id}`}
                          className="block truncate font-semibold text-foreground hover:text-primary"
                        >
                          {fullName}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {[contact.jobTitle, contact.company?.name]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </p>
                      </div>
                      {contact.isPrimary && (
                        <Badge variant="secondary" className="text-[10px]">
                          Primary
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {contact.email && <span className="truncate">{contact.email}</span>}
                      {contact.phone && <span>{contact.phone}</span>}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-muted-foreground">
                        {contact.owner?.name || "Unassigned"} ·{" "}
                        {formatShortDate(contact.createdAt)}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Edit contact"
                          onClick={() => {
                            setEditing(contact);
                            setDialogOpen(true);
                          }}
                          className="h-9 w-9 cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Delete contact"
                          onClick={() => setDeleting(contact)}
                          className="h-9 w-9 cursor-pointer hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block">
              <TableShell>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Contact</TableHead>
                      <TableHead>{isEdu ? "Institution" : "Company"}</TableHead>
                      <TableHead>Email / Phone</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((contact) => {
                      const fullName = [contact.firstName, contact.lastName]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <TableRow key={contact.id}>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                to={`/dashboard/contacts/${contact.id}`}
                                className="font-medium text-foreground hover:text-primary hover:underline"
                              >
                                {fullName}
                              </Link>
                              {isEdu && contact.contactType && (
                                <Badge variant="outline" className="text-[10px]">
                                  {contact.contactType}
                                </Badge>
                              )}
                              {contact.isPrimary && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Primary
                                </Badge>
                              )}
                            </div>
                            {!isEdu && contact.jobTitle && (
                              <div className="text-xs text-muted-foreground">
                                {contact.jobTitle}
                              </div>
                            )}
                            {isEdu && contact.relation && (
                              <div className="text-xs text-muted-foreground">
                                Relation: {contact.relation}
                              </div>
                            )}
                            {(contact.city || contact.state) && (
                              <div className="text-xs text-muted-foreground">
                                {[contact.city, contact.state].filter(Boolean).join(", ")}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            {contact.company ? (
                              <Link
                                to={`/dashboard/companies/${contact.company.id}`}
                                className="text-foreground hover:text-primary hover:underline"
                              >
                                {contact.company.name}
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <div>{contact.email || "—"}</div>
                            <div>{contact.phone || ""}</div>
                          </TableCell>
                          <TableCell>
                            {contact.owner ? (
                              <div className="flex items-center gap-2 text-sm">
                                <UserAvatar
                                  name={contact.owner.name}
                                  avatar={contact.owner.avatar}
                                  size="xs"
                                />
                                <span className="truncate">{contact.owner.name}</span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs tabular-nums text-muted-foreground">
                            {formatShortDate(contact.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Edit contact"
                                onClick={() => {
                                  setEditing(contact);
                                  setDialogOpen(true);
                                }}
                                className="h-8 w-8 cursor-pointer"
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Delete contact"
                                onClick={() => setDeleting(contact)}
                                className="h-8 w-8 cursor-pointer hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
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

      <ContactFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        contact={editing}
        companies={companies}
        owners={owners}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete contact?"
        description={
          deleting
            ? `Are you sure you want to permanently delete "${[deleting.firstName, deleting.lastName].filter(Boolean).join(" ")}" and all its notes?`
            : ""
        }
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
