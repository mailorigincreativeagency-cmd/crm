import { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  Lock,
  Mail,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Loader2,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  LoadingState,
  SurfaceCard,
  responsiveDialogClass,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type CrmActivity,
  type CrmActivityEntityType,
  type CrmActivityType,
  type CrmVisibility,
} from "@/services/crm.service";
import { ConfirmDeleteDialog, formatDateTime } from "./crmUi";

const ACTIVITY_TYPE_META: Record<
  CrmActivityType,
  { label: string; icon: typeof MessageSquareText }
> = {
  NOTE: { label: "Note", icon: MessageSquareText },
  CALL: { label: "Call", icon: Phone },
  EMAIL: { label: "Email", icon: Mail },
  MEETING: { label: "Meeting", icon: CalendarClock },
  STATUS_CHANGE: { label: "Status change", icon: MessageSquareText },
};

interface CrmActivitiesTimelineProps {
  entityType: CrmActivityEntityType;
  entityId: string;
  defaultType?: CrmActivityType;
  filterTypes?: CrmActivityType[];
  title?: string;
  hideTypeSelector?: boolean;
  submitLabel?: string;
  placeholder?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  externalRefreshKey?: number;
  onActivityCreated?: () => void;
}

export function CrmActivitiesTimeline({
  entityType,
  entityId,
  defaultType = "NOTE",
  filterTypes,
  title = "Notes & Activity Timeline",
  hideTypeSelector = false,
  submitLabel = "Add Note",
  placeholder = "Write a note, call outcome, or meeting update...",
  emptyTitle = "No notes yet",
  emptyDescription = "Log calls, emails, meetings, or internal notes above.",
  externalRefreshKey,
  onActivityCreated,
}: CrmActivitiesTimelineProps) {
  const [items, setItems] = useState<CrmActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add note inline form
  const [type, setType] = useState<CrmActivityType>(defaultType);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<CrmVisibility>("INTERNAL");
  const [saving, setSaving] = useState(false);

  // Edit dialog
  const [editing, setEditing] = useState<CrmActivity | null>(null);
  const [editType, setEditType] = useState<CrmActivityType>("NOTE");
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editVisibility, setEditVisibility] = useState<CrmVisibility>("INTERNAL");
  const [editSaving, setEditSaving] = useState(false);

  // Delete confirm
  const [deleting, setDeleting] = useState<CrmActivity | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const filterKey = filterTypes ? filterTypes.join(",") : "";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await crmService.listActivities(entityType, entityId);
      setItems(
        filterTypes && filterTypes.length > 0
          ? data.filter((a) => filterTypes.includes(a.type))
          : data,
      );
    } catch (err) {
      setError(getApiErrorMessage(err, "Could not load notes timeline."));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, entityId, filterKey]);

  useEffect(() => {
    void load();
  }, [load, externalRefreshKey]);

  useEffect(() => {
    setType(defaultType);
  }, [defaultType]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) {
      toast.error("Please enter a note.");
      return;
    }
    setSaving(true);
    try {
      const created = await crmService.createActivity({
        entityType,
        entityId,
        type,
        subject: subject.trim() || null,
        body: body.trim(),
        visibility,
      });
      if (!filterTypes || filterTypes.length === 0 || filterTypes.includes(created.type)) {
        setItems((prev) => [created, ...prev]);
      }
      setSubject("");
      setBody("");
      setType(defaultType);
      setVisibility("INTERNAL");
      toast.success(defaultType === "CALL" ? "Call logged." : "Note added.");
      onActivityCreated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save entry."));
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (item: CrmActivity) => {
    setEditing(item);
    setEditType(item.type);
    setEditSubject(item.subject || "");
    setEditBody(item.body || "");
    setEditVisibility(item.visibility);
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editBody.trim()) return;
    setEditSaving(true);
    try {
      const updated = await crmService.updateActivity(editing.id, {
        type: editType,
        subject: editSubject.trim() || null,
        body: editBody.trim(),
        visibility: editVisibility,
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setEditing(null);
      toast.success("Note updated.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to update note."));
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await crmService.deleteActivity(deleting.id);
      setItems((prev) => prev.filter((it) => it.id !== deleting.id));
      setDeleting(null);
      toast.success("Note deleted.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete note."));
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <SurfaceCard className="p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <Badge variant="secondary" className="tabular-nums">
          {items.length}
        </Badge>
      </div>

      {/* Add Note Form */}
      <form
        onSubmit={handleAdd}
        className="mb-6 space-y-3 rounded-xl border border-border bg-muted/30 p-3 sm:p-4"
      >
        <div className={`grid grid-cols-1 gap-3 ${hideTypeSelector ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
          {!hideTypeSelector && (
            <div>
              <Label className="mb-1.5 block text-xs">Type</Label>
              <Select
                value={type}
                onValueChange={(v) => setType(v as CrmActivityType)}
              >
                <SelectTrigger className="min-h-[42px] w-full sm:min-h-[36px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NOTE">Note</SelectItem>
                  <SelectItem value="CALL">Call</SelectItem>
                  <SelectItem value="EMAIL">Email</SelectItem>
                  <SelectItem value="MEETING">Meeting</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label className="mb-1.5 block text-xs">Visibility</Label>
            <Select
              value={visibility}
              onValueChange={(v) => setVisibility(v as CrmVisibility)}
            >
              <SelectTrigger className="min-h-[42px] w-full sm:min-h-[36px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="INTERNAL">Internal only</SelectItem>
                <SelectItem value="CLIENT">Client visible (future portal)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Subject (optional)</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Discovery call summary"
              maxLength={255}
              className="min-h-[42px] sm:min-h-[36px]"
            />
          </div>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Details</Label>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={placeholder}
            rows={3}
          />
        </div>
        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={saving || !body.trim()}
            className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {submitLabel}
          </Button>
        </div>
      </form>

      {/* Timeline List */}
      {loading ? (
        <LoadingState rows={3} variant="cards" className="p-0" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={MessageSquareText}
          title={emptyTitle}
          description={emptyDescription}
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const meta = ACTIVITY_TYPE_META[item.type] || ACTIVITY_TYPE_META.NOTE;
            const Icon = meta.icon;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-border bg-background p-3.5 sm:p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-foreground">
                          {item.subject || meta.label}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {meta.label}
                        </Badge>
                        {item.visibility === "CLIENT" ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            <Eye className="h-3 w-3" />
                            Client
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="gap-1 text-[10px]">
                            <Lock className="h-3 w-3" />
                            Internal
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {item.createdBy && (
                          <>
                            <UserAvatar
                              name={item.createdBy.name}
                              avatar={item.createdBy.avatar}
                              size="xs"
                              className="h-4 w-4"
                            />
                            <span>{item.createdBy.name}</span>
                            <span>·</span>
                          </>
                        )}
                        <span className="tabular-nums">
                          {formatDateTime(item.occurredAt || item.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Edit note"
                      onClick={() => openEdit(item)}
                      className="h-9 w-9 cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Delete note"
                      onClick={() => setDeleting(item)}
                      className="h-9 w-9 cursor-pointer text-muted-foreground hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {item.body && (
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-foreground/90">
                    {item.body}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Edit Note</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={handleEditSave}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5 block text-xs">Type</Label>
                  <Select
                    value={editType}
                    onValueChange={(v) => setEditType(v as CrmActivityType)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NOTE">Note</SelectItem>
                      <SelectItem value="CALL">Call</SelectItem>
                      <SelectItem value="EMAIL">Email</SelectItem>
                      <SelectItem value="MEETING">Meeting</SelectItem>
                      <SelectItem value="STATUS_CHANGE">Status change</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">Visibility</Label>
                  <Select
                    value={editVisibility}
                    onValueChange={(v) => setEditVisibility(v as CrmVisibility)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="INTERNAL">Internal only</SelectItem>
                      <SelectItem value="CLIENT">Client visible</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Subject (optional)</Label>
                <Input
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  maxLength={255}
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Details</Label>
                <Textarea
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  rows={4}
                  required
                />
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={editSaving || !editBody.trim()}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                {editSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete note?"
        description="This note will be permanently removed from the timeline."
        loading={deleteLoading}
        onConfirm={handleDelete}
      />
    </SurfaceCard>
  );
}
