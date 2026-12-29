import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Globe,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type Company,
  type CrmUserRef,
} from "@/services/crm.service";
import {
  CompanyStatusBadge,
  ConfirmDeleteDialog,
  formatDateTime,
} from "./crmUi";
import { CompanyFormDialog } from "./CompaniesPage";
import { ContactFormDialog } from "./ContactsPage";
import { CrmActivitiesTimeline } from "./CrmActivitiesTimeline";
import { CrmFollowUpsPanel } from "./CrmFollowUpsPanel";
import { useCrmConfig } from "@/hooks/useCrmConfig";

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [company, setCompany] = useState<Company | null>(null);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [data, ownerList] = await Promise.all([
        crmService.getCompany(id),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
      ]);
      setCompany(data);
      setOwners(ownerList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Company not found."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async () => {
    if (!company) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteCompany(company.id);
      toast.success("Company deleted.");
      navigate("/dashboard/companies");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete company."));
    } finally {
      setDeleteLoading(false);
    }
  };

  if (loading) {
    return (
      <SurfaceCard>
        <LoadingState rows={4} variant="cards" />
      </SurfaceCard>
    );
  }

  if (error || !company) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load company"
          message={error || "Company not found."}
          onRetry={() => void load()}
        />
      </SurfaceCard>
    );
  }

  const contacts = company.contacts ?? [];

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <Link
        to="/dashboard/companies"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {isEdu ? "Institutions" : "Companies"}
      </Link>

      <PageHeader
        title={company.name}
        badge={<CompanyStatusBadge status={company.status} />}
        description={
          isEdu ? company.institutionType || "Institution" : company.industry || "Account"
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setEditOpen(true)}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Button>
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <SurfaceCard className="space-y-4 p-4 sm:p-6">
            <h2 className="text-base font-semibold text-foreground">Details</h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Email</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 break-all">
                  <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span>{company.email || "—"}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Phone</dt>
                <dd className="mt-0.5 flex items-center gap-1.5">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span>{company.phone || "—"}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Website</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 break-all">
                  <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                  {company.website ? (
                    <a
                      href={company.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      {company.website}
                    </a>
                  ) : (
                    <span>—</span>
                  )}
                </dd>
              </div>
              {isEdu ? (
                <>
                  <div>
                    <dt className="text-xs text-muted-foreground">Institution Type</dt>
                    <dd className="mt-0.5">{company.institutionType || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Contact Person</dt>
                    <dd className="mt-0.5">{company.contactPerson || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Courses Offered</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{company.coursesOffered || "—"}</dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt className="text-xs text-muted-foreground">GST Number</dt>
                  <dd className="mt-0.5 tabular-nums">{company.gstNumber || "—"}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-muted-foreground">City / State</dt>
                <dd className="mt-0.5">
                  {[company.city, company.state].filter(Boolean).join(", ") || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Address</dt>
                <dd className="mt-0.5 flex items-start gap-1.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="whitespace-pre-wrap">{company.address || "—"}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Owner</dt>
                <dd className="mt-1">
                  {company.owner ? (
                    <div className="flex items-center gap-2">
                      <UserAvatar
                        name={company.owner.name}
                        avatar={company.owner.avatar}
                        size="xs"
                      />
                      <span>{company.owner.name}</span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">Unassigned</span>
                  )}
                </dd>
              </div>
              {company.clientUserCount > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  {company.clientUserCount} client login account(s) linked. Deleting this company is blocked until those accounts are removed or reassigned.
                </div>
              )}
              <div className="border-t border-border pt-3 text-xs text-muted-foreground">
                <div>Created: {formatDateTime(company.createdAt)}</div>
                <div>Updated: {formatDateTime(company.updatedAt)}</div>
              </div>
            </dl>
          </SurfaceCard>

          <SurfaceCard className="p-4 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">
                Contacts ({contacts.length})
              </h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAddContactOpen(true)}
                className="cursor-pointer gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </div>
            {contacts.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No contacts linked"
                description="Add people who work at this company."
                className="py-6 sm:py-8"
              />
            ) : (
              <div className="space-y-2.5">
                {contacts.map((c) => {
                  const fullName = [c.firstName, c.lastName].filter(Boolean).join(" ");
                  return (
                    <Link
                      key={c.id}
                      to={`/dashboard/contacts/${c.id}`}
                      className="block rounded-lg border border-border p-3 transition-colors hover:bg-muted/40"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{fullName}</span>
                        {c.isPrimary && (
                          <Badge variant="secondary" className="text-[10px]">
                            Primary
                          </Badge>
                        )}
                      </div>
                      {c.jobTitle && (
                        <div className="text-xs text-muted-foreground">{c.jobTitle}</div>
                      )}
                      {c.email && (
                        <div className="mt-1 truncate text-xs text-muted-foreground">
                          {c.email}
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
          <CrmFollowUpsPanel
            entityType="COMPANY"
            entityId={company.id}
            owners={owners}
            defaultAssigneeId={company.ownerId}
          />
        </div>

        <div className="lg:col-span-2">
          <CrmActivitiesTimeline entityType="COMPANY" entityId={company.id} />
        </div>
      </div>

      <CompanyFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        company={company}
        owners={owners}
        onSaved={load}
      />

      <ContactFormDialog
        open={addContactOpen}
        onOpenChange={setAddContactOpen}
        contact={null}
        defaultCompanyId={company.id}
        companies={[company]}
        owners={owners}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={company.clientUserCount > 0 ? "Cannot delete company" : "Delete company?"}
        description={
          company.clientUserCount > 0
            ? `"${company.name}" has ${company.clientUserCount} linked client user account(s). Reassign or remove them before deleting this company.`
            : `Are you sure you want to permanently delete "${company.name}" and its notes? Linked contacts will stay without a company.`
        }
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
