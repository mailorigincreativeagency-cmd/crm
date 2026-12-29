import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Mail,
  Pencil,
  Phone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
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
  type CrmUserRef,
  type Lead,
} from "@/services/crm.service";
import {
  ConfirmDeleteDialog,
  LeadSourceBadge,
  LeadStatusBadge,
  formatDateTime,
} from "./crmUi";
import { LeadFormDialog } from "./LeadsPage";
import { CrmActivitiesTimeline } from "./CrmActivitiesTimeline";

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [lead, setLead] = useState<Lead | null>(null);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [data, ownerList] = await Promise.all([
        crmService.getLead(id),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
      ]);
      setLead(data);
      setOwners(ownerList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Lead not found."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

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
        badge={<LeadStatusBadge status={lead.status} />}
        description={lead.companyName || "Individual prospect"}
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
        <SurfaceCard className="space-y-4 p-4 sm:p-6">
          <h2 className="text-base font-semibold text-foreground">Details</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Company</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                <span>{lead.companyName || "—"}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 break-all">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span>{lead.email || "—"}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Phone</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <span>{lead.phone || "—"}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Source</dt>
              <dd className="mt-1">
                <LeadSourceBadge source={lead.source} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Owner</dt>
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
            <div>
              <dt className="text-xs text-muted-foreground">Summary Notes</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-foreground/85">
                {lead.notes || "—"}
              </dd>
            </div>
            <div className="border-t border-border pt-3 text-xs text-muted-foreground">
              <div>Created: {formatDateTime(lead.createdAt)}</div>
              <div>Updated: {formatDateTime(lead.updatedAt)}</div>
            </div>
          </dl>
        </SurfaceCard>

        <div className="lg:col-span-2">
          <CrmActivitiesTimeline entityType="LEAD" entityId={lead.id} />
        </div>
      </div>

      <LeadFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        lead={lead}
        owners={owners}
        onSaved={load}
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
