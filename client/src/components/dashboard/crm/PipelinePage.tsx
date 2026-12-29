import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  KanbanSquare,
  Loader2,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  responsiveDialogClass,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type Company,
  type Contact,
  type CrmUserRef,
  type Deal,
  type DealStatus,
  type PipelineStage,
} from "@/services/crm.service";
import {
  ConfirmDeleteDialog,
  DEAL_STATUS_OPTIONS,
  DealStatusBadge,
  formatMoney,
  formatShortDate,
} from "./crmUi";
import { useCrmConfig } from "@/hooks/useCrmConfig";

export function DealFormDialog({
  open,
  onOpenChange,
  deal,
  stages,
  companies,
  contacts,
  owners,
  defaultStageId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal: Deal | null;
  stages: PipelineStage[];
  companies: Company[];
  contacts: Contact[];
  owners: CrmUserRef[];
  defaultStageId?: string;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    title: "",
    service: "",
    stageId: "",
    companyId: "",
    primaryContactId: "",
    value: "",
    currency: "INR",
    expectedCloseDate: "",
    status: "OPEN" as DealStatus,
    lostReason: "",
    ownerId: "",
  });
  const [saving, setSaving] = useState(false);
  const { services: verticalServices, terminology } = useCrmConfig();

  useEffect(() => {
    if (!open) return;
    if (deal) {
      setForm({
        title: deal.title,
        service: deal.service || "",
        stageId: deal.stageId,
        companyId: deal.companyId || "",
        primaryContactId: deal.primaryContactId || "",
        value: deal.value !== undefined && deal.value !== null ? String(deal.value) : "",
        currency: deal.currency || "INR",
        expectedCloseDate: deal.expectedCloseDate || "",
        status: deal.status,
        lostReason: deal.lostReason || "",
        ownerId: deal.ownerId || "",
      });
    } else {
      setForm({
        title: "",
        service: "",
        stageId: defaultStageId || stages[0]?.id || "",
        companyId: "",
        primaryContactId: "",
        value: "",
        currency: "INR",
        expectedCloseDate: "",
        status: "OPEN",
        lostReason: "",
        ownerId: "",
      });
    }
  }, [open, deal, defaultStageId, stages]);

  const filteredContacts = useMemo(() => {
    if (!form.companyId) return contacts;
    return contacts.filter((c) => !c.companyId || c.companyId === form.companyId);
  }, [contacts, form.companyId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("Deal title is required.");
      return;
    }
    if (!form.stageId) {
      toast.error("Please choose a pipeline stage.");
      return;
    }
    const valueNum = form.value.trim() ? Number(form.value) : 0;
    if (!Number.isFinite(valueNum) || valueNum < 0) {
      toast.error("Enter a valid non-negative value.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        service: form.service.trim() || null,
        stageId: form.stageId,
        companyId: form.companyId || null,
        primaryContactId: form.primaryContactId || null,
        value: valueNum,
        currency: (form.currency || "INR").toUpperCase(),
        expectedCloseDate: form.expectedCloseDate || null,
        lostReason: form.lostReason.trim() || null,
        ownerId: form.ownerId || undefined,
      };
      if (deal) {
        await crmService.updateDeal(deal.id, payload);
        toast.success("Deal updated.");
      } else {
        await crmService.createDeal(payload);
        toast.success("Deal created.");
      }
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save deal."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <DialogTitle>{deal ? "Edit Deal" : "New Deal"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">Deal Title *</Label>
                <Input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Website Redesign Retainer"
                  required
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Stage *</Label>
                <Select
                  value={form.stageId}
                  onValueChange={(v) => setForm({ ...form, stageId: v })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select stage" />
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
                <Label className="mb-1.5 block text-xs">{terminology.service}</Label>
                <Input
                  list="crm-deal-service-options"
                  value={form.service}
                  onChange={(e) => setForm({ ...form, service: e.target.value })}
                  placeholder="Select or type..."
                />
                {verticalServices.length > 0 && (
                  <datalist id="crm-deal-service-options">
                    {verticalServices.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Value</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.value}
                  onChange={(e) => setForm({ ...form, value: e.target.value })}
                  placeholder="0"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Currency</Label>
                <Input
                  value={form.currency}
                  onChange={(e) =>
                    setForm({ ...form, currency: e.target.value.toUpperCase() })
                  }
                  maxLength={3}
                  placeholder="INR"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Company</Label>
                <Select
                  value={form.companyId || "__none__"}
                  onValueChange={(v) =>
                    setForm({ ...form, companyId: v === "__none__" ? "" : v })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="No company" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No company</SelectItem>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Primary Contact</Label>
                <Select
                  value={form.primaryContactId || "__none__"}
                  onValueChange={(v) =>
                    setForm({
                      ...form,
                      primaryContactId: v === "__none__" ? "" : v,
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="No contact" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No contact</SelectItem>
                    {filteredContacts.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {[c.firstName, c.lastName].filter(Boolean).join(" ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            <div>
              <Label className="mb-1.5 block text-xs">Lost Reason (optional)</Label>
              <Textarea
                value={form.lostReason}
                onChange={(e) => setForm({ ...form, lostReason: e.target.value })}
                rows={2}
                placeholder="Reason if deal was lost..."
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
              {deal ? "Save Changes" : "Create Deal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StageManagerDialog({
  open,
  onOpenChange,
  stages,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stages: PipelineStage[];
  onChanged: () => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [isWon, setIsWon] = useState(false);
  const [isLost, setIsLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<PipelineStage | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await crmService.createPipelineStage({
        name: name.trim(),
        color,
        isWon,
        isLost,
      });
      setName("");
      setIsWon(false);
      setIsLost(false);
      toast.success("Stage added.");
      await onChanged();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to add stage."));
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= stages.length) return;
    const ids = stages.map((s) => s.id);
    const tmp = ids[idx];
    ids[idx] = ids[target];
    ids[target] = tmp;
    setBusy(true);
    try {
      await crmService.reorderPipelineStages(ids);
      await onChanged();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to reorder stages."));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await crmService.deletePipelineStage(deleting.id);
      toast.success("Stage deleted.");
      setDeleting(null);
      await onChanged();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete stage."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Manage Pipeline Stages</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            <form onSubmit={handleAdd} className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <Label className="mb-1 block text-xs">New Stage Name *</Label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Negotiation"
                    required
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Color</Label>
                  <Input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-9 w-16 cursor-pointer p-1"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={isWon}
                      onCheckedChange={(v) => {
                        setIsWon(Boolean(v));
                        if (v) setIsLost(false);
                      }}
                    />
                    Won stage
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={isLost}
                      onCheckedChange={(v) => {
                        setIsLost(Boolean(v));
                        if (v) setIsWon(false);
                      }}
                    />
                    Lost stage
                  </label>
                </div>
                <Button type="submit" size="sm" disabled={busy || !name.trim()} className="cursor-pointer gap-1">
                  <Plus className="h-3.5 w-3.5" />
                  Add Stage
                </Button>
              </div>
            </form>

            <div className="space-y-2">
              {stages.map((s, idx) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color || "#64748b" }}
                    />
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    {s.isWon && (
                      <Badge variant="outline" className="text-[10px] text-emerald-700">
                        Won
                      </Badge>
                    )}
                    {s.isLost && (
                      <Badge variant="outline" className="text-[10px] text-rose-700">
                        Lost
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy || idx === 0}
                      onClick={() => void handleMove(idx, -1)}
                      aria-label="Move up"
                      className="h-8 w-8 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy || idx === stages.length - 1}
                      onClick={() => void handleMove(idx, 1)}
                      aria-label="Move down"
                      className="h-8 w-8 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      onClick={() => setDeleting(s)}
                      aria-label="Delete stage"
                      className="h-8 w-8 cursor-pointer hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete pipeline stage?"
        description={
          deleting
            ? `Delete "${deleting.name}"? Stages containing deals cannot be deleted until those deals are moved.`
            : ""
        }
        loading={busy}
        onConfirm={handleDelete}
      />
    </>
  );
}

function DealCard({
  deal,
  onEdit,
  overlay = false,
}: {
  deal: Deal;
  onEdit: (deal: Deal) => void;
  overlay?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: deal.id, disabled: overlay });

  const style =
    !overlay && transform
      ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
      : undefined;

  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      style={style}
      {...(overlay ? {} : listeners)}
      {...(overlay ? {} : attributes)}
      className={`touch-none rounded-xl border border-border bg-background p-3 shadow-xs transition-shadow ${
        isDragging ? "opacity-40" : "hover:shadow-sm"
      } ${overlay ? "rotate-1 shadow-lg ring-2 ring-primary/40" : "cursor-grab active:cursor-grabbing"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          to={`/dashboard/deals/${deal.id}`}
          onClick={(e) => e.stopPropagation()}
          className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground hover:text-primary"
        >
          {deal.title}
        </Link>
        {!overlay && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Edit deal"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(deal);
            }}
            className="h-7 w-7 shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
          {formatMoney(deal.value, deal.currency)}
        </span>
        {deal.service && (
          <Badge variant="secondary" className="text-[10px] font-normal">
            {deal.service}
          </Badge>
        )}
      </div>

      {deal.company && (
        <div className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
          <Building2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{deal.company.name}</span>
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {deal.owner ? (
            <>
              <UserAvatar
                name={deal.owner.name}
                avatar={deal.owner.avatar}
                size="xs"
                className="h-5 w-5"
              />
              <span className="truncate">{deal.owner.name}</span>
            </>
          ) : (
            <span>Unassigned</span>
          )}
        </div>
        {deal.expectedCloseDate ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
            <CalendarClock className="h-3 w-3" />
            {formatShortDate(deal.expectedCloseDate)}
          </span>
        ) : (
          <DealStatusBadge status={deal.status} />
        )}
      </div>
    </div>
  );
}

function StageColumn({
  stage,
  deals,
  onAddDeal,
  onEditDeal,
}: {
  stage: PipelineStage;
  deals: Deal[];
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });

  const totalValue = deals.reduce((sum, d) => sum + Number(d.value || 0), 0);

  return (
    <div
      ref={setNodeRef}
      className={`flex w-[290px] shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors sm:w-[310px] ${
        isOver ? "border-primary bg-primary/5" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: stage.color || "#64748b" }}
            />
            <h3 className="truncate text-sm font-semibold text-foreground">
              {stage.name}
            </h3>
            <Badge variant="secondary" className="tabular-nums text-[10px]">
              {deals.length}
            </Badge>
          </div>
          <div className="mt-0.5 pl-4 text-xs font-medium tabular-nums text-muted-foreground">
            {formatMoney(totalValue, "INR")}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Add deal to ${stage.name}`}
          onClick={() => onAddDeal(stage.id)}
          className="h-8 w-8 shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex min-h-[160px] flex-1 flex-col gap-2.5 p-2.5">
        {deals.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
            Drop deals here
          </div>
        ) : (
          deals.map((deal) => (
            <DealCard key={deal.id} deal={deal} onEdit={onEditDeal} />
          ))
        )}
      </div>
    </div>
  );
}

export default function PipelinePage() {
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dealDialogOpen, setDealDialogOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [defaultStageId, setDefaultStageId] = useState<string | undefined>(
    undefined,
  );
  const [stagesOpen, setStagesOpen] = useState(false);
  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 8 },
    }),
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    void crmService.listOwners().then(setOwners).catch(() => {});
    void crmService
      .listCompanies({ pageSize: 100 })
      .then((r) => setCompanies(r.items))
      .catch(() => {});
    void crmService
      .listContacts({ pageSize: 100 })
      .then((r) => setContacts(r.items))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stageList, dealList] = await Promise.all([
        crmService.listPipelineStages(),
        crmService.listDeals({
          search: debouncedSearch || undefined,
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          ownerId: ownerFilter !== "ALL" ? ownerFilter : undefined,
        }),
      ]);
      setStages(stageList);
      setDeals(dealList);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load pipeline."));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, ownerFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const dealsByStage = useMemo(() => {
    const map = new Map<string, Deal[]>();
    for (const s of stages) map.set(s.id, []);
    for (const d of deals) {
      const bucket = map.get(d.stageId);
      if (bucket) bucket.push(d);
    }
    return map;
  }, [stages, deals]);

  const totalPipelineValue = useMemo(
    () =>
      deals
        .filter((d) => d.status !== "LOST")
        .reduce((sum, d) => sum + Number(d.value || 0), 0),
    [deals],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const deal = deals.find((d) => d.id === String(event.active.id)) ?? null;
    setActiveDeal(deal);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDeal(null);
    const { active, over } = event;
    if (!over) return;
    const dealId = String(active.id);
    const targetStageId = String(over.id);
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stageId === targetStageId) return;
    if (!stages.some((s) => s.id === targetStageId)) return;

    const prevDeals = deals;
    const targetStage = stages.find((s) => s.id === targetStageId);
    setDeals((cur) =>
      cur.map((d) =>
        d.id === dealId
          ? {
              ...d,
              stageId: targetStageId,
              status: targetStage?.isWon
                ? "WON"
                : targetStage?.isLost
                  ? "LOST"
                  : "OPEN",
            }
          : d,
      ),
    );

    try {
      const updated = await crmService.moveDeal(dealId, {
        stageId: targetStageId,
        position: (dealsByStage.get(targetStageId)?.length ?? 0),
      });
      setDeals((cur) => cur.map((d) => (d.id === dealId ? updated : d)));
      toast.success(`Moved to ${targetStage?.name || "stage"}.`);
    } catch (err) {
      setDeals(prevDeals);
      toast.error(getApiErrorMessage(err, "Failed to move deal."));
    }
  };

  const activeFilters =
    (statusFilter !== "ALL" ? 1 : 0) +
    (ownerFilter !== "ALL" ? 1 : 0) +
    (search ? 1 : 0);

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 pb-8">
      <PageHeader
        title="Pipeline"
        badge={deals.length}
        description={`Open & won pipeline value: ${formatMoney(totalPipelineValue, "INR")}`}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStagesOpen(true)}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
            >
              <Settings2 className="h-4 w-4" />
              Stages
            </Button>
            <Button
              type="button"
              onClick={() => {
                setEditingDeal(null);
                setDefaultStageId(stages[0]?.id);
                setDealDialogOpen(true);
              }}
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[38px] sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              New Deal
            </Button>
          </>
        }
      />

      <FilterBar
        onClear={() => {
          setSearch("");
          setDebouncedSearch("");
          setStatusFilter("ALL");
          setOwnerFilter("ALL");
        }}
        activeCount={activeFilters}
      >
        <div className="min-w-[200px] flex-1">
          <FilterField label="Search">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Deal title or service..."
              ariaLabel="Search deals"
            />
          </FilterField>
        </div>
        <FilterField label="Status">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px] sm:w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              {DEAL_STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label="Owner">
          <Select value={ownerFilter} onValueChange={setOwnerFilter}>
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

      {loading ? (
        <SurfaceCard>
          <LoadingState rows={4} variant="cards" />
        </SurfaceCard>
      ) : error ? (
        <SurfaceCard>
          <ErrorState message={error} onRetry={() => void load()} />
        </SurfaceCard>
      ) : stages.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            icon={KanbanSquare}
            title="No pipeline stages yet"
            description="Create your first stage to start tracking deals."
            action={
              <Button onClick={() => setStagesOpen(true)} className="cursor-pointer gap-1.5">
                <Plus className="h-4 w-4" />
                Add Stage
              </Button>
            }
          />
        </SurfaceCard>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={(e) => void handleDragEnd(e)}
        >
          <div className="flex gap-3 overflow-x-auto pb-3">
            {stages.map((stage) => (
              <StageColumn
                key={stage.id}
                stage={stage}
                deals={dealsByStage.get(stage.id) ?? []}
                onAddDeal={(stageId) => {
                  setEditingDeal(null);
                  setDefaultStageId(stageId);
                  setDealDialogOpen(true);
                }}
                onEditDeal={(deal) => {
                  setEditingDeal(deal);
                  setDealDialogOpen(true);
                }}
              />
            ))}
          </div>
          <DragOverlay>
            {activeDeal ? (
              <DealCard deal={activeDeal} onEdit={() => {}} overlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <DealFormDialog
        open={dealDialogOpen}
        onOpenChange={setDealDialogOpen}
        deal={editingDeal}
        stages={stages}
        companies={companies}
        contacts={contacts}
        owners={owners}
        defaultStageId={defaultStageId}
        onSaved={load}
      />

      <StageManagerDialog
        open={stagesOpen}
        onOpenChange={setStagesOpen}
        stages={stages}
        onChanged={load}
      />
    </div>
  );
}
