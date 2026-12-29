import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  Pencil,
  Trash2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  type Deal,
  type PipelineStage,
} from "@/services/crm.service";
import {
  ConfirmDeleteDialog,
  DealStatusBadge,
  formatDateTime,
  formatMoney,
  formatShortDate,
} from "./crmUi";
import { DealFormDialog } from "./PipelinePage";
import { CrmActivitiesTimeline } from "./CrmActivitiesTimeline";
import { CrmFollowUpsPanel } from "./CrmFollowUpsPanel";

export default function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [deal, setDeal] = useState<Deal | null>(null);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [movingStage, setMovingStage] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [d, s, o, comp, cont] = await Promise.all([
        crmService.getDeal(id),
        crmService.listPipelineStages(),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
        crmService.listCompanies({ pageSize: 100 }).then((r) => r.items).catch(() => [] as Company[]),
        crmService.listContacts({ pageSize: 100 }).then((r) => r.items).catch(() => [] as Contact[]),
      ]);
      setDeal(d);
      setStages(s);
      setOwners(o);
      setCompanies(comp);
      setContacts(cont);
    } catch (err) {
      setError(getApiErrorMessage(err, "Deal not found."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStageChange = async (stageId: string) => {
    if (!deal || stageId === deal.stageId) return;
    setMovingStage(true);
    try {
      const updated = await crmService.moveDeal(deal.id, {
        stageId,
        position: deal.position ?? 0,
      });
      setDeal(updated);
      toast.success("Stage updated.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to update stage."));
    } finally {
      setMovingStage(false);
    }
  };

  const handleDelete = async () => {
    if (!deal) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteDeal(deal.id);
      toast.success("Deal deleted.");
      navigate("/dashboard/pipeline");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete deal."));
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

  if (error || !deal) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load deal"
          message={error || "Deal not found."}
          onRetry={() => void load()}
        />
      </SurfaceCard>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <Link
        to="/dashboard/pipeline"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Pipeline
      </Link>

      <PageHeader
        title={deal.title}
        badge={<DealStatusBadge status={deal.status} />}
        description={
          [formatMoney(deal.value, deal.currency), deal.service]
            .filter(Boolean)
            .join(" · ")
        }
        actions={
          <>
            <Select
              value={deal.stageId}
              disabled={movingStage}
              onValueChange={(v) => void handleStageChange(v)}
            >
              <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[190px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stages.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
                <dt className="text-xs text-muted-foreground">Value</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(deal.value, deal.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Service</dt>
                <dd className="mt-1">
                  {deal.service ? (
                    <Badge variant="secondary">{deal.service}</Badge>
                  ) : (
                    <span>—</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Company</dt>
                <dd className="mt-0.5 flex items-center gap-1.5">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  {deal.company ? (
                    <Link
                      to={`/dashboard/companies/${deal.company.id}`}
                      className="text-primary hover:underline"
                    >
                      {deal.company.name}
                    </Link>
                  ) : (
                    <span>—</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Primary Contact</dt>
                <dd className="mt-0.5 flex items-center gap-1.5">
                  <User className="h-4 w-4 text-muted-foreground" />
                  {deal.primaryContact ? (
                    <Link
                      to={`/dashboard/contacts/${deal.primaryContact.id}`}
                      className="text-primary hover:underline"
                    >
                      {[deal.primaryContact.firstName, deal.primaryContact.lastName]
                        .filter(Boolean)
                        .join(" ")}
                    </Link>
                  ) : (
                    <span>—</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Expected Close</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 tabular-nums">
                  <CalendarClock className="h-4 w-4 text-muted-foreground" />
                  <span>{formatShortDate(deal.expectedCloseDate)}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Owner</dt>
                <dd className="mt-1">
                  {deal.owner ? (
                    <div className="flex items-center gap-2">
                      <UserAvatar
                        name={deal.owner.name}
                        avatar={deal.owner.avatar}
                        size="xs"
                      />
                      <span>{deal.owner.name}</span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">Unassigned</span>
                  )}
                </dd>
              </div>
              {deal.lostReason && (
                <div>
                  <dt className="text-xs text-muted-foreground">Lost Reason</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-rose-700 dark:text-rose-300">
                    {deal.lostReason}
                  </dd>
                </div>
              )}
              <div className="border-t border-border pt-3 text-xs text-muted-foreground">
                <div>Created: {formatDateTime(deal.createdAt)}</div>
                <div>Updated: {formatDateTime(deal.updatedAt)}</div>
              </div>
            </dl>
          </SurfaceCard>

          <CrmFollowUpsPanel
            entityType="DEAL"
            entityId={deal.id}
            owners={owners}
            defaultAssigneeId={deal.ownerId}
          />
        </div>

        <div className="lg:col-span-2">
          <CrmActivitiesTimeline entityType="DEAL" entityId={deal.id} />
        </div>
      </div>

      <DealFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        deal={deal}
        stages={stages}
        companies={companies}
        contacts={contacts}
        owners={owners}
        onSaved={load}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete deal?"
        description={`Are you sure you want to permanently delete "${deal.title}" and all its notes?`}
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
