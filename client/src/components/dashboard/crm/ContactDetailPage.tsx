import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Eye,
  Mail,
  Pencil,
  Phone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type Company,
  type Contact,
  type CrmUserRef,
} from "@/services/crm.service";
import { ConfirmDeleteDialog, formatDateTime } from "./crmUi";
import { ContactFormDialog } from "./ContactsPage";
import { CrmActivitiesTimeline } from "./CrmActivitiesTimeline";
import { CrmFollowUpsPanel } from "./CrmFollowUpsPanel";
import { CrmConsentPanel } from "./CrmConsentPanel";
import { useAuthStore } from "@/stores";
import { useCrmConfig } from "@/hooks/useCrmConfig";

export default function ContactDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [contact, setContact] = useState<Contact | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [eraseLoading, setEraseLoading] = useState(false);
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === "Admin";
  const { verticalType } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [data, ownerList, compList] = await Promise.all([
        crmService.getContact(id),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
        crmService.listCompanies({ pageSize: 100 }).then((r) => r.items).catch(() => [] as Company[]),
      ]);
      setContact(data);
      setOwners(ownerList);
      setCompanies(compList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Contact not found."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async () => {
    if (!contact) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteContact(contact.id);
      toast.success("Contact deleted.");
      navigate("/dashboard/contacts");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete contact."));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleErase = async () => {
    if (!contact) return;
    setEraseLoading(true);
    try {
      await crmService.erasePerson({
        entityType: "CONTACT",
        entityId: contact.id,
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

  if (loading) {
    return (
      <SurfaceCard>
        <LoadingState rows={4} variant="cards" />
      </SurfaceCard>
    );
  }

  if (error || !contact) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load contact"
          message={error || "Contact not found."}
          onRetry={() => void load()}
        />
      </SurfaceCard>
    );
  }

  const fullName = [contact.firstName, contact.lastName].filter(Boolean).join(" ");

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <Link
        to="/dashboard/contacts"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {isEdu ? "Students & Guardians" : "Contacts"}
      </Link>

      <PageHeader
        title={fullName}
        badge={
          contact.isPrimary ? (
            <Badge variant="secondary">Primary</Badge>
          ) : undefined
        }
        description={
          [contact.jobTitle, contact.company?.name].filter(Boolean).join(" · ") ||
          "Contact"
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
            {isAdmin && contact.firstName !== "Erased Person" && (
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
        <SurfaceCard className="space-y-4 p-4 sm:p-6">
          <h2 className="text-base font-semibold text-foreground">Details</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Company</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                {contact.company ? (
                  <Link
                    to={`/dashboard/companies/${contact.company.id}`}
                    className="text-primary hover:underline"
                  >
                    {contact.company.name}
                  </Link>
                ) : (
                  <span>—</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 break-all">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span>{contact.email || "—"}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Phone</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <span>{contact.phone || "—"}</span>
              </dd>
            </div>
            {isEdu && (
              <>
                <div>
                  <dt className="text-xs text-muted-foreground">Type</dt>
                  <dd className="mt-1">
                    <Badge variant="secondary">
                      {contact.contactType || "STUDENT"}
                    </Badge>
                  </dd>
                </div>
                {contact.relation && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Relation</dt>
                    <dd className="mt-0.5">{contact.relation}</dd>
                  </div>
                )}
              </>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">City / State</dt>
              <dd className="mt-0.5">
                {[contact.city, contact.state].filter(Boolean).join(", ") || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Portal visibility</dt>
              <dd className="mt-1">
                {contact.isClientVisible ? (
                  <Badge
                    variant="outline"
                    className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    <Eye className="h-3 w-3" />
                    Client visible (future portal)
                  </Badge>
                ) : (
                  <Badge variant="outline">Internal only</Badge>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Owner</dt>
              <dd className="mt-1">
                {contact.owner ? (
                  <div className="flex items-center gap-2">
                    <UserAvatar
                      name={contact.owner.name}
                      avatar={contact.owner.avatar}
                      size="xs"
                    />
                    <span>{contact.owner.name}</span>
                  </div>
                ) : (
                  <span className="text-muted-foreground">Unassigned</span>
                )}
              </dd>
            </div>
            <div className="border-t border-border pt-3 text-xs text-muted-foreground">
              <div>Created: {formatDateTime(contact.createdAt)}</div>
              <div>Updated: {formatDateTime(contact.updatedAt)}</div>
            </div>
          </dl>
        </SurfaceCard>

        <CrmConsentPanel
          entityType="CONTACT"
          entityId={contact.id}
          consentStatus={contact.consentStatus}
          dndCall={contact.dndCall}
          dndWhatsapp={contact.dndWhatsapp}
          dndEmail={contact.dndEmail}
          onUpdated={load}
        />

        <CrmFollowUpsPanel
          entityType="CONTACT"
          entityId={contact.id}
          owners={owners}
          defaultAssigneeId={contact.ownerId}
        />
        </div>

        <div className="lg:col-span-2">
          <CrmActivitiesTimeline entityType="CONTACT" entityId={contact.id} />
        </div>
      </div>

      <ContactFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        contact={contact}
        companies={companies}
        owners={owners}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={eraseOpen}
        onOpenChange={setEraseOpen}
        title="Erase & anonymize this person?"
        description="This permanently removes their name, email, phone, notes, linked follow-up text, and matching activity/import error data. Only a PII-free erasure record is kept."
        confirmLabel="Erase Permanently"
        loading={eraseLoading}
        onConfirm={handleErase}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete contact?"
        description={`Are you sure you want to permanently delete "${fullName}" and all its notes?`}
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
