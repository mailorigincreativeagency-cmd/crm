import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
  EmptyState,
  ErrorState,
  LoadingState,
  SurfaceCard,
  responsiveDialogClass,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type CrmActivityEntityType,
  type CrmUserRef,
  type FollowUpTask,
} from "@/services/crm.service";
import { formatShortDate } from "./crmUi";

const PRIORITY_STYLES: Record<string, string> = {
  LOW: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300",
  MEDIUM:
    "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300",
  HIGH: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300",
  URGENT:
    "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300",
};

interface CrmFollowUpsPanelProps {
  entityType: CrmActivityEntityType;
  entityId: string;
  owners: CrmUserRef[];
  defaultAssigneeId?: string | null;
}

export function CrmFollowUpsPanel({
  entityType,
  entityId,
  owners,
  defaultAssigneeId,
}: CrmFollowUpsPanelProps) {
  const [items, setItems] = useState<FollowUpTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [assigneeId, setAssigneeId] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await crmService.listFollowUps(entityType, entityId));
    } catch (err) {
      setError(getApiErrorMessage(err, "Could not load follow-ups."));
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAdd = () => {
    setTitle("");
    setDescription("");
    setDueDate("");
    setPriority("MEDIUM");
    setAssigneeId(defaultAssigneeId || "");
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Follow-up title is required.");
      return;
    }
    setSaving(true);
    try {
      await crmService.createFollowUp({
        entityType,
        entityId,
        title: title.trim(),
        description: description.trim() || null,
        dueDate: dueDate ? new Date(`${dueDate}T10:00:00`).toISOString() : null,
        priority,
        assigneeId: assigneeId || null,
      });
      toast.success("Follow-up task created.");
      setOpen(false);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to create follow-up."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SurfaceCard className="p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-foreground">Follow-ups</h2>
          <Badge variant="secondary" className="tabular-nums">
            {items.length}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard/tasks"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
          >
            All Tasks
            <ExternalLink className="h-3 w-3" />
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={openAdd}
            className="cursor-pointer gap-1"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingState rows={2} variant="cards" className="p-0" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No follow-ups yet"
          description="Schedule a call or next action as a task."
          className="py-6 sm:py-8"
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((task) => (
            <div
              key={task.id}
              className="rounded-lg border border-border bg-background p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="break-words text-sm font-medium text-foreground">
                    {task.title}
                  </div>
                  {task.description && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {task.description}
                    </p>
                  )}
                </div>
                <Badge
                  variant="outline"
                  className={PRIORITY_STYLES[task.priority] || ""}
                >
                  {task.priority}
                </Badge>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <Badge variant="secondary" className="text-[10px]">
                  {task.status.replace(/_/g, " ")}
                </Badge>
                {task.dueDate && (
                  <span className="tabular-nums">
                    Due {formatShortDate(task.dueDate)}
                  </span>
                )}
                {task.assignee && <span>{task.assignee.name}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Schedule Follow-up</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={handleSave}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              <div>
                <Label className="mb-1.5 block text-xs">Title *</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Call back about proposal"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5 block text-xs">Due Date</Label>
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">Priority</Label>
                  <Select
                    value={priority}
                    onValueChange={(v) =>
                      setPriority(v as "LOW" | "MEDIUM" | "HIGH" | "URGENT")
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LOW">Low</SelectItem>
                      <SelectItem value="MEDIUM">Medium</SelectItem>
                      <SelectItem value="HIGH">High</SelectItem>
                      <SelectItem value="URGENT">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label className="mb-1.5 block text-xs">Assignee</Label>
                  <Select
                    value={assigneeId || "__default__"}
                    onValueChange={(v) =>
                      setAssigneeId(v === "__default__" ? "" : v)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Record owner or me" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">Record owner or me</SelectItem>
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
                <Label className="mb-1.5 block text-xs">Notes (optional)</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="Context for this follow-up..."
                />
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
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
                Create Follow-up
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SurfaceCard>
  );
}
