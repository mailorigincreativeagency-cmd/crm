// components/dashboard/kanban/TaskDetailModal.tsx

import {
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/ui/user-avatar";
import { LinkifiedText } from "@/components/ui/linkified-text";
import { TaskAttachmentsSection } from "./TaskAttachmentsSection";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow } from "date-fns";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  CornerDownRight,
  History,
  ListChecks,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { TaskActivityTimeline } from "./TaskActivityTimeline";
import { CommentBody } from "./CommentBody";
import { CommentComposer } from "./CommentComposer";
import { formatCommentPlain, type CommentMentionDict } from "./commentMentions";
import {
  PriorityBadge,
  StatusBadge,
  responsiveDialogClass,
} from "../shared";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { toast } from "sonner";
import { formatLocalDateTime } from "@/utils/date";
import { cn } from "@/lib/utils";
import {
  SUBTASK_PRIORITY_OPTIONS,
  SUBTASK_STATUS_OPTIONS,
  SUBTASK_STATUS_SELECT_CLASSES,
  formatIsoToDDMMYYYY,
  formatPriorityLabel,
  formatStatusLabel,
  formatSubtaskProgressLabel,
  isCancelledStatus,
  isCompletedStatus,
  isDueDateOverdue,
  parseDueDateToIso,
  type SubtaskItem,
  type SubtaskProgress,
} from "@/utils/subtask";

interface AssignableMember {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  teamName: string | null;
}

interface TaskDetailData {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  teamName: string | null;
  teamId: string | null;
  assignees: string[];
  assigneeIds?: string[];
  assigneeId: string | null;
  assigneeDetails?: { id: string; name: string; avatar: string | null }[];
  dueDate: string | null;
  creatorName: string | null;
  createdById: string;
  createdAt: string;
  isSubtask?: boolean;
  parentTaskId?: string | null;
  parentTitle?: string | null;
  parentDueDate?: string | null;
  isAfterParentDueDate?: boolean;
  canViewParent?: boolean;
  canAddSubtask?: boolean;
  canEditTask?: boolean;
  canDeleteTask?: boolean;
  subtaskProgress?: SubtaskProgress | null;
  subtasks?: SubtaskItem[];
}

interface TaskDetailModalProps {
  task: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    teamName: string;
    teamId: string;
    assignees: string[];
    assigneeId: string | null;
    assigneeDetails?: { id: string; name: string; avatar: string | null }[];
    dueDate: string | null;
    creatorName: string | null;
    createdById: string;
    createdAt: string;
  } | null;
  open: boolean;
  onClose: () => void;
  onEdit: (task: any) => void;
  initialSection?: "comments" | "history";
  onTaskChanged?: () => void;
}

interface Comment {
  id: string;
  content: string;
  plainContent?: string;
  canUseEveryone?: boolean;
  mentions?: CommentMentionDict;
  createdAt: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
}

function extractApiError(error: any, fallback: string): string {
  const raw = error?.response?.data?.error;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw.message === "string") return raw.message;
  return fallback;
}

export function TaskDetailModal({
  task,
  open,
  onClose,
  onEdit,
  initialSection = "comments",
  onTaskChanged,
}: TaskDetailModalProps) {
  const { user } = useAuthStore();
  const isAdmin = (user?.permissions || []).includes("user_management");

  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetailData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [comments, setComments] = useState<Comment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [copiedCommentId, setCopiedCommentId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"comments" | "history">(
    "comments",
  );
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Quick inline sub-task creation state
  const [assignableMembers, setAssignableMembers] = useState<
    AssignableMember[]
  >([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [assigneePopoverOpen, setAssigneePopoverOpen] = useState(false);
  const [subTitle, setSubTitle] = useState("");
  const [subPriority, setSubPriority] = useState<string>("Medium");
  const [subDueDate, setSubDueDate] = useState("");
  const [subAssigneeIds, setSubAssigneeIds] = useState<string[]>([]);
  const [creatingSubtask, setCreatingSubtask] = useState(false);
  const [addSubtaskError, setAddSubtaskError] = useState<string | null>(null);

  // Per-row sub-task saving & delete confirmation
  const [updatingSubIds, setUpdatingSubIds] = useState<Record<string, boolean>>(
    {},
  );
  const [subtaskToDelete, setSubtaskToDelete] = useState<{
    id: string;
    title: string;
    commentCount: number | null;
  } | null>(null);
  const [deletingSubtask, setDeletingSubtask] = useState(false);

  const commentsContainerRef = useRef<HTMLDivElement | null>(null);
  const mentionMenuOpenRef = useRef(false);
  const quickTitleRef = useRef<HTMLInputElement | null>(null);
  const refocusQuickTitleRef = useRef(false);

  // Sync currentTaskId whenever modal opens or prop task changes
  useEffect(() => {
    if (open && task?.id) {
      setCurrentTaskId(task.id);
      setActiveSection(initialSection);
      setAddSubtaskError(null);
      setDetailError(null);
    } else if (!open) {
      setCurrentTaskId(null);
      setDetail(null);
      setDetailError(null);
      setCommentsError(null);
      setSubTitle("");
      setSubPriority("Medium");
      setSubDueDate("");
      setSubAssigneeIds([]);
      setAddSubtaskError(null);
      setAssigneePopoverOpen(false);
    }
  }, [open, task?.id, initialSection]);

  // Refocus quick-add title input immediately after submission completes
  useEffect(() => {
    if (!creatingSubtask && refocusQuickTitleRef.current) {
      refocusQuickTitleRef.current = false;
      requestAnimationFrame(() => {
        quickTitleRef.current?.focus();
      });
    }
  }, [creatingSubtask]);

  const fetchDetail = async (id: string) => {
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const res = await apiClient.get(`/tasks/${id}`);
      if (res.data?.success && res.data.data) {
        setDetail(res.data.data);
      } else {
        setDetailError("Could not load task details.");
      }
    } catch (error: any) {
      setDetailError(
        extractApiError(error, "Could not load task details. Please try again."),
      );
    } finally {
      setLoadingDetail(false);
    }
  };

  const fetchComments = async (id: string) => {
    setLoadingComments(true);
    setCommentsError(null);
    try {
      const res = await apiClient.get(`/tasks/${id}/comments`);
      if (res.data.success) {
        setComments(res.data.data || []);
      } else {
        setCommentsError("Could not load comments.");
      }
    } catch (error: any) {
      setCommentsError(extractApiError(error, "Failed to load comments."));
    } finally {
      setLoadingComments(false);
    }
  };

  const fetchAssignableMembers = async () => {
    setMembersLoading(true);
    setMembersError(null);
    try {
      const res = await apiClient.get("/tasks/assignable-members");
      if (res.data?.success && Array.isArray(res.data.data)) {
        setAssignableMembers(res.data.data);
      } else {
        setMembersError("Could not load team members.");
      }
    } catch (error: any) {
      setMembersError(extractApiError(error, "Could not load members."));
    } finally {
      setMembersLoading(false);
    }
  };

  useEffect(() => {
    if (open && currentTaskId) {
      void fetchDetail(currentTaskId);
      void fetchComments(currentTaskId);
      setHistoryRefreshKey((k) => k + 1);
      setAddSubtaskError(null);
      setAssigneePopoverOpen(false);
    }
  }, [open, currentTaskId]);

  // Preload active workspace members when viewing a task that allows adding sub-tasks
  useEffect(() => {
    if (
      open &&
      detail &&
      !detail.isSubtask &&
      detail.canAddSubtask &&
      assignableMembers.length === 0 &&
      !membersLoading &&
      !membersError
    ) {
      void fetchAssignableMembers();
    }
  }, [
    open,
    detail?.id,
    detail?.isSubtask,
    detail?.canAddSubtask,
    assignableMembers.length,
    membersLoading,
    membersError,
  ]);

  // Auto-scroll comments on new comment
  useEffect(() => {
    if (!commentsContainerRef.current) return;
    requestAnimationFrame(() => {
      const container = commentsContainerRef.current;
      if (!container) return;
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
  }, [comments]);

  const handleToggleSubAssignee = (memberId: string) => {
    setSubAssigneeIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId],
    );
  };

  const handleCreateSubtask = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = subTitle.trim();
    if (!trimmed || !currentTaskId || creatingSubtask) return;

    setCreatingSubtask(true);
    setAddSubtaskError(null);
    refocusQuickTitleRef.current = true;
    try {
      const res = await apiClient.post(`/tasks/${currentTaskId}/subtasks`, {
        title: trimmed,
        priority: subPriority,
        dueDate: subDueDate || null,
        assigneeIds: subAssigneeIds,
      });
      if (res.data?.success) {
        setSubTitle("");
        setSubAssigneeIds([]);
        setSubDueDate("");
        setAssigneePopoverOpen(false);
        if (res.data?.warning) {
          toast.warning(res.data.warning);
        } else {
          toast.success("Sub-task added");
        }
        await fetchDetail(currentTaskId);
        setHistoryRefreshKey((k) => k + 1);
        onTaskChanged?.();
      } else {
        setAddSubtaskError("Failed to add sub-task. Please try again.");
      }
    } catch (error: any) {
      setAddSubtaskError(
        extractApiError(error, "Failed to add sub-task. Please try again."),
      );
    } finally {
      setCreatingSubtask(false);
    }
  };

  const handleSubtaskStatusChange = async (
    subId: string,
    newStatus: string,
  ) => {
    if (!currentTaskId) return;
    setUpdatingSubIds((prev) => ({ ...prev, [subId]: true }));
    try {
      const res = await apiClient.put(`/tasks/${subId}`, { status: newStatus });
      if (res.data?.warning) {
        toast.warning(res.data.warning);
      }
      await fetchDetail(currentTaskId);
      setHistoryRefreshKey((k) => k + 1);
      onTaskChanged?.();
    } catch (error: any) {
      toast.error(extractApiError(error, "Failed to update sub-task status"));
    } finally {
      setUpdatingSubIds((prev) => {
        const next = { ...prev };
        delete next[subId];
        return next;
      });
    }
  };

  const openSubtaskDeleteConfirm = async (sub: SubtaskItem) => {
    setSubtaskToDelete({ id: sub.id, title: sub.title, commentCount: null });
    try {
      const res = await apiClient.get(`/tasks/${sub.id}/delete-preview`);
      if (res.data?.success && res.data.data) {
        setSubtaskToDelete({
          id: sub.id,
          title: sub.title,
          commentCount: res.data.data.totalCommentsLost ?? 0,
        });
      }
    } catch {
      setSubtaskToDelete({ id: sub.id, title: sub.title, commentCount: 0 });
    }
  };

  const confirmDeleteSubtask = async () => {
    if (!subtaskToDelete || !currentTaskId) return;
    setDeletingSubtask(true);
    try {
      await apiClient.delete(`/tasks/${subtaskToDelete.id}`);
      toast.success("Sub-task deleted");
      setSubtaskToDelete(null);
      await fetchDetail(currentTaskId);
      setHistoryRefreshKey((k) => k + 1);
      onTaskChanged?.();
    } catch (error: any) {
      toast.error(extractApiError(error, "Failed to delete sub-task"));
    } finally {
      setDeletingSubtask(false);
    }
  };

  const handleSendComment = async (canonicalContent: string): Promise<boolean> => {
    const content = canonicalContent.trim();
    const targetId = currentTaskId || task?.id;
    if (!content || !targetId || sending) return false;

    setSending(true);
    try {
      const res = await apiClient.post(`/tasks/${targetId}/comments`, {
        content,
      });
      if (res.data.success) {
        setComments((prev) => [...prev, res.data.data]);
        setHistoryRefreshKey((k) => k + 1);
        toast.success("Comment added");
        return true;
      }
      return false;
    } catch (error: any) {
      toast.error(extractApiError(error, "Failed to add comment"));
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleCopyComment = async (comment: Comment) => {
    try {
      const plain =
        comment.plainContent ??
        formatCommentPlain(
          comment.content,
          comment.mentions,
          Boolean(comment.canUseEveryone),
        );
      await navigator.clipboard.writeText(plain);
      setCopiedCommentId(comment.id);
      toast.success("Comment copied");
      window.setTimeout(() => {
        setCopiedCommentId((current) =>
          current === comment.id ? null : current,
        );
      }, 1500);
    } catch {
      toast.error("Failed to copy comment");
    }
  };

  const getRelativeTime = (date: string) => {
    try {
      return formatDistanceToNow(new Date(date), { addSuffix: true });
    } catch {
      return "";
    }
  };

  if (!task) return null;

  const isSwitchingTask = Boolean(detail && currentTaskId && detail.id !== currentTaskId);
  const displayTask: TaskDetailData =
    detail && !isSwitchingTask
      ? detail
      : {
          ...task,
          isSubtask: false,
          subtasks: [],
          subtaskProgress: null,
          canAddSubtask: false,
          canEditTask: true,
        };

  const displayStatus = formatStatusLabel(displayTask.status);
  const displayPriority = formatPriorityLabel(displayTask.priority);
  const activeTaskId = currentTaskId || task.id;
  const isParentOverdue = isDueDateOverdue(
    displayTask.dueDate,
    displayTask.status,
  );
  const isSubtaskView = Boolean(displayTask.isSubtask);

  const handleEditClick = () => {
    onEdit({
      ...displayTask,
      status: displayStatus,
      priority: displayPriority,
      teamName: displayTask.teamName || "No Team",
      teamId: displayTask.teamId || "",
      selectTeam: displayTask.teamId || displayTask.teamName || "",
      selectMember: displayTask.assignees || [],
      assigneeIds: displayTask.assigneeIds || [],
    });
  };

  const progress = displayTask.subtaskProgress;
  const progressPct =
    progress && progress.activeTotal > 0
      ? Math.round((progress.done / progress.activeTotal) * 100)
      : 0;
  const subtasks = displayTask.subtasks || [];
  const selectedMembers = assignableMembers.filter((m) =>
    subAssigneeIds.includes(m.id),
  );
  const isInitialSubtasksLoading =
    loadingDetail && (!detail || isSwitchingTask);
  const parentDueDateIso = parseDueDateToIso(displayTask.dueDate);
  const isQuickDateAfterParent = Boolean(
    !isSubtaskView &&
      subDueDate &&
      parentDueDateIso &&
      subDueDate > parentDueDateIso,
  );

  // ============================================================
  // LEFT COLUMN: TASK DETAILS + COMMENTS / HISTORY
  // ============================================================
  const detailsAndActivityContent = (
    <div className="space-y-5">
      {/* Description */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Description
        </span>
        <DialogDescription className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground/90 [overflow-wrap:anywhere]">
          {displayTask.description ? (
            <LinkifiedText
              text={displayTask.description}
              showExternalIcon
              stopPropagation
            />
          ) : (
            <span className="italic text-muted-foreground">No description provided.</span>
          )}
        </DialogDescription>
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl border bg-muted/20 p-3.5 text-sm sm:gap-x-6 sm:p-4">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Status
          </span>
          <div className="mt-1">
            <StatusBadge status={displayStatus} />
          </div>
        </div>

        <div>
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Priority
          </span>
          <div className="mt-1">
            <PriorityBadge priority={displayPriority} />
          </div>
        </div>

        <div>
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Team
          </span>
          <p className="mt-1 font-medium text-foreground">
            {displayTask.teamName || "N/A"}
          </p>
        </div>

        <div>
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Due Date
          </span>
          <p
            className={cn(
              "mt-1 flex flex-wrap items-center gap-1.5 font-medium",
              isParentOverdue && "text-rose-600 dark:text-rose-400",
            )}
          >
            <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" />
            <span>{displayTask.dueDate || "Not set"}</span>
            {isParentOverdue && (
              <span className="rounded bg-rose-100 px-1.5 py-0 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                Overdue
              </span>
            )}
            {displayTask.isSubtask && displayTask.isAfterParentDueDate && (
              <span
                className="rounded bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                title={`This is after the parent task's due date (${displayTask.parentDueDate}).`}
              >
                After parent ({displayTask.parentDueDate})
              </span>
            )}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Assignees
          </span>
          {displayTask.assigneeDetails &&
          displayTask.assigneeDetails.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {displayTask.assigneeDetails.map((member) => (
                <div
                  key={member.id}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-background py-0.5 pl-0.5 pr-2 text-xs font-medium"
                >
                  <UserAvatar
                    name={member.name}
                    avatar={member.avatar}
                    size="xs"
                  />
                  <span>{member.name}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 break-words font-medium text-muted-foreground">
              {displayTask.assignees?.join(", ") || "Unassigned"}
            </p>
          )}
        </div>

        <div className="col-span-2 sm:col-span-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Created by
          </span>
          <p className="mt-1 font-medium text-foreground">
            {displayTask.creatorName || "Unknown"}
          </p>
        </div>
      </div>

      {/* File Attachments (tasks & sub-tasks) */}
      <TaskAttachmentsSection
        taskId={activeTaskId}
        onChanged={() => {
          setHistoryRefreshKey((k) => k + 1);
          onTaskChanged?.();
        }}
      />

      {/* Comments & Activity History */}
      <section className="border-t pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setActiveSection("comments")}
              className={cn(
                "inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none sm:min-h-[32px]",
                activeSection === "comments"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Comments
              {comments.length > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums">
                  {comments.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("history")}
              className={cn(
                "inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none sm:min-h-[32px]",
                activeSection === "history"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <History className="h-3.5 w-3.5" />
              Activity
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {activeSection === "comments"
              ? "Updates, questions, and links"
              : "Timeline in local time"}
          </p>
        </div>

        {activeSection === "history" ? (
          <TaskActivityTimeline
            taskId={activeTaskId}
            currentUserId={user?.id}
            refreshKey={historyRefreshKey}
          />
        ) : (
          <>
            <div
              ref={commentsContainerRef}
              className="max-h-[260px] space-y-3 overflow-y-auto rounded-xl border bg-muted/10 p-3 pr-2"
            >
              {loadingComments ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <Loader2 className="mb-2 h-5 w-5 animate-spin" />
                  <span className="text-xs">Loading comments...</span>
                </div>
              ) : commentsError ? (
                <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                  <AlertCircle className="h-5 w-5 text-rose-500" />
                  <p className="text-xs text-muted-foreground">{commentsError}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 cursor-pointer gap-1 text-xs"
                    onClick={() => void fetchComments(activeTaskId)}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </Button>
                </div>
              ) : comments.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-muted">
                    <Send className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium">No comments yet</p>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">
                    Share an update, ask a question, or paste a useful link.
                  </p>
                </div>
              ) : (
                comments.map((comment) => {
                  const isCurrentUser = comment.userId === user?.id;
                  const { date, time } = formatLocalDateTime(comment.createdAt);
                  const relativeTime = getRelativeTime(comment.createdAt);

                  return (
                    <div
                      key={comment.id}
                      className={cn(
                        "group flex gap-2.5 rounded-xl p-2 transition-colors",
                        isCurrentUser
                          ? "bg-blue-50/70 dark:bg-blue-950/20"
                          : "hover:bg-muted/50",
                      )}
                    >
                      <UserAvatar
                        name={comment.userName}
                        avatar={comment.userAvatar}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-xs font-semibold">
                              {isCurrentUser ? "You" : comment.userName}
                            </span>
                            <span
                              className="text-[11px] text-muted-foreground"
                              title={`${date} ${time}`}
                            >
                              {relativeTime}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 shrink-0 cursor-pointer text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none sm:h-7 sm:w-7"
                            onClick={() => void handleCopyComment(comment)}
                            title="Copy comment"
                            aria-label="Copy comment"
                          >
                            {copiedCommentId === comment.id ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </Button>
                        </div>
                        <CommentBody
                          content={comment.content}
                          mentions={comment.mentions}
                          canUseEveryone={Boolean(comment.canUseEveryone)}
                          onOpenTask={(linkedId) => setCurrentTaskId(linkedId)}
                          className="mt-1"
                        />
                        <div className="mt-1 text-[10px] text-muted-foreground/70">
                          {date} at {time}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <CommentComposer
              taskId={activeTaskId}
              user={user}
              sending={sending}
              onSubmit={handleSendComment}
              onDropdownOpenChange={(isOpen) => {
                mentionMenuOpenRef.current = isOpen;
              }}
            />
          </>
        )}
      </section>
    </div>
  );

  // ============================================================
  // RIGHT COLUMN: SUB-TASKS PANEL (Top-level tasks only)
  // ============================================================
  const subtasksPanelContent = (
    <div className="flex min-h-0 flex-col gap-4 lg:h-full lg:flex-1">
      {/* Header + progress bar */}
      <div className="shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <ListChecks className="h-4 w-4 text-primary" />
              Sub-tasks
            </h3>
            {progress && progress.total > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {progress.total}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {isInitialSubtasksLoading ? (
              <Skeleton className="h-4 w-20" />
            ) : progress && progress.total > 0 ? (
              <>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    progress.activeTotal > 0 && progress.open === 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-foreground",
                  )}
                >
                  {formatSubtaskProgressLabel(progress)}
                </span>
                {progress.cancelled > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    · {progress.cancelled} cancelled
                  </span>
                )}
              </>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                0 of 0 done
              </span>
            )}
          </div>
        </div>

        <Progress
          value={progressPct}
          className="h-2 bg-muted"
          indicatorClassName={
            progress && progress.activeTotal > 0 && progress.open === 0
              ? "bg-emerald-500"
              : "bg-primary"
          }
        />
      </div>

      {/* Error banner (with retry) */}
      {detailError && !loadingDetail && (
        <div className="flex shrink-0 items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <p>{detailError}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 cursor-pointer gap-1 border-rose-300 bg-background text-xs hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/50"
              onClick={() => void fetchDetail(activeTaskId)}
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* Sub-task list */}
      <div className="min-h-0 space-y-2 lg:flex-1 lg:overflow-y-auto lg:pr-1">
        {isInitialSubtasksLoading ? (
          <div className="space-y-2 rounded-xl border bg-card p-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 py-1">
                <Skeleton className="h-4 w-4 rounded" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-7 w-20 rounded-md" />
              </div>
            ))}
          </div>
        ) : subtasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-background/60 px-4 py-8 text-center">
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <ListChecks className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground">
              No sub-tasks yet
            </p>
            <p className="mt-1 max-w-[240px] text-xs leading-5 text-muted-foreground">
              {displayTask.canAddSubtask
                ? "Split this task into smaller steps using the quick row below."
                : "Sub-tasks added by the task owner or an Admin will appear here."}
            </p>
          </div>
        ) : (
          <div className="divide-y rounded-xl border bg-card shadow-xs">
            {subtasks.map((sub) => {
              const subStatus = formatStatusLabel(sub.status);
              const subPriorityLabel = formatPriorityLabel(sub.priority);
              const done = isCompletedStatus(sub.status);
              const cancelled = isCancelledStatus(sub.status);
              const muted = done || cancelled;
              const overdue = isDueDateOverdue(sub.dueDate, sub.status);
              const saving = Boolean(updatingSubIds[sub.id]);
              const canEditSub =
                isAdmin ||
                Boolean(displayTask.canAddSubtask) ||
                sub.createdById === user?.id ||
                (sub.assigneeIds || []).includes(user?.id || "");
              const canDeleteSub =
                isAdmin ||
                sub.createdById === user?.id ||
                displayTask.createdById === user?.id;
              const primaryAssignee = sub.assigneeDetails?.[0] || null;
              const extraAssigneeCount = Math.max(
                (sub.assigneeDetails?.length || 0) - 1,
                0,
              );

              return (
                <div
                  key={sub.id}
                  className={cn(
                    "group flex items-start gap-2.5 p-3 transition-colors",
                    muted
                      ? "bg-muted/30 dark:bg-muted/20"
                      : "hover:bg-muted/20",
                  )}
                >
                  {/* Done tick box */}
                  <div className="pt-0.5">
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    ) : (
                      <Checkbox
                        checked={done}
                        disabled={!canEditSub || saving || cancelled}
                        onCheckedChange={(checked) => {
                          void handleSubtaskStatusChange(
                            sub.id,
                            checked ? "Done" : "Todo",
                          );
                        }}
                        aria-label={`Mark "${sub.title}" as ${done ? "Todo" : "Done"}`}
                        className="cursor-pointer"
                      />
                    )}
                  </div>

                  {/* Main content + controls (wrap cleanly on mobile without orphaned trash icon) */}
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentTaskId(sub.id)}
                        className={cn(
                          "block w-full cursor-pointer break-words text-left text-sm font-medium leading-snug transition-colors hover:text-primary",
                          muted && "text-muted-foreground line-through",
                        )}
                        title={`Open sub-task: ${sub.title}`}
                      >
                        {sub.title}
                      </button>

                      {/* Meta row: assignee avatar+name, due date (red if overdue), priority */}
                      <div
                        className={cn(
                          "flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]",
                          muted && "opacity-70",
                        )}
                      >
                        {primaryAssignee ? (
                          <span
                            className="inline-flex max-w-[160px] items-center gap-1 text-muted-foreground"
                            title={(sub.assigneeDetails || [])
                              .map((a) => a.name)
                              .join(", ")}
                          >
                            <UserAvatar
                              name={primaryAssignee.name}
                              avatar={primaryAssignee.avatar}
                              size="xs"
                            />
                            <span className="truncate font-medium text-foreground/85">
                              {primaryAssignee.name}
                            </span>
                            {extraAssigneeCount > 0 && (
                              <span className="rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground">
                                +{extraAssigneeCount}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/80">
                            Unassigned
                          </span>
                        )}

                        {sub.dueDate && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 whitespace-nowrap",
                              overdue
                                ? "font-semibold text-rose-600 dark:text-rose-400"
                                : "text-muted-foreground",
                            )}
                          >
                            <Calendar className="h-3 w-3 shrink-0" />
                            <span>{sub.dueDate}</span>
                            {overdue && (
                              <span className="text-[10px]">(overdue)</span>
                            )}
                          </span>
                        )}

                        {sub.isAfterParentDueDate && (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            title={`This is after the parent task's due date (${displayTask.dueDate}).`}
                          >
                            After parent
                          </span>
                        )}

                        <PriorityBadge
                          priority={subPriorityLabel}
                          className="h-4 px-1.5 py-0 text-[9px] leading-none"
                        />
                      </div>
                    </div>

                    {/* Right controls: status & delete always side-by-side */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      {canEditSub ? (
                        <Select
                          value={subStatus}
                          disabled={saving}
                          onValueChange={(v) =>
                            void handleSubtaskStatusChange(sub.id, v)
                          }
                        >
                          <SelectTrigger
                            className={cn(
                              "min-h-[40px] w-[112px] cursor-pointer text-[11px] font-medium sm:min-h-[30px] sm:h-7 sm:w-[104px]",
                              SUBTASK_STATUS_SELECT_CLASSES[subStatus],
                            )}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {SUBTASK_STATUS_OPTIONS.map((s) => (
                              <SelectItem
                                key={s}
                                value={s}
                                className="min-h-[36px] cursor-pointer text-xs sm:min-h-0"
                              >
                                {s}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <StatusBadge status={subStatus} />
                      )}

                      {canDeleteSub && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 cursor-pointer text-muted-foreground hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 sm:h-7 sm:w-7"
                          onClick={() => void openSubtaskDeleteConfirm(sub)}
                          title="Delete sub-task"
                          aria-label={`Delete sub-task ${sub.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick inline add row (always visible when allowed) */}
      {displayTask.canAddSubtask && (
        <form
          onSubmit={handleCreateSubtask}
          className="shrink-0 space-y-2 rounded-xl border bg-card p-2.5 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              ref={quickTitleRef}
              placeholder="Add sub-task (Enter)..."
              value={subTitle}
              onChange={(e) => {
                setSubTitle(e.target.value);
                if (addSubtaskError) setAddSubtaskError(null);
              }}
              disabled={creatingSubtask}
              aria-label="New sub-task title"
              className="h-8 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
            <Button
              type="submit"
              size="sm"
              className="min-h-[40px] shrink-0 cursor-pointer gap-1 px-3 text-xs sm:h-7 sm:min-h-0 sm:px-2.5"
              disabled={!subTitle.trim() || creatingSubtask}
            >
              {creatingSubtask ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : null}
              Add
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
            {/* Assignee picker popover */}
            <Popover
              open={assigneePopoverOpen}
              onOpenChange={setAssigneePopoverOpen}
            >
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px] max-w-[165px] cursor-pointer gap-1.5 px-2.5 text-xs font-normal sm:h-7 sm:min-h-0 sm:px-2 sm:text-[11px]"
                  disabled={creatingSubtask}
                >
                  {selectedMembers.length === 1 ? (
                    <>
                      <UserAvatar
                        name={selectedMembers[0].name}
                        avatar={selectedMembers[0].avatar}
                        size="xs"
                      />
                      <span className="truncate">{selectedMembers[0].name}</span>
                    </>
                  ) : selectedMembers.length > 1 ? (
                    <>
                      <UserPlus className="h-3 w-3 shrink-0" />
                      <span>{selectedMembers.length} assignees</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-3 w-3 shrink-0 text-muted-foreground" />
                      <span className="text-muted-foreground">Assignee</span>
                    </>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 p-2">
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-xs font-semibold">Assign members</span>
                  {subAssigneeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSubAssigneeIds([])}
                      className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {membersLoading ? (
                  <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading members...
                  </div>
                ) : membersError ? (
                  <div className="flex flex-col items-center gap-2 py-3 text-center">
                    <span className="text-xs text-rose-600 dark:text-rose-400">
                      {membersError}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 cursor-pointer text-[11px]"
                      onClick={() => void fetchAssignableMembers()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : assignableMembers.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    No active members found.
                  </p>
                ) : (
                  <div className="max-h-48 space-y-0.5 overflow-y-auto">
                    {assignableMembers.map((m) => {
                      const selected = subAssigneeIds.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleToggleSubAssignee(m.id)}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                            selected
                              ? "bg-primary/10 text-primary"
                              : "hover:bg-muted",
                          )}
                        >
                          <UserAvatar
                            name={m.name}
                            avatar={m.avatar}
                            size="xs"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{m.name}</div>
                            {m.teamName && (
                              <div className="truncate text-[10px] text-muted-foreground">
                                {m.teamName}
                              </div>
                            )}
                          </div>
                          {selected && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </PopoverContent>
            </Popover>

            {/* Quick due date */}
            <div className="relative flex items-center">
              <Input
                type="date"
                value={subDueDate}
                onChange={(e) => setSubDueDate(e.target.value)}
                disabled={creatingSubtask}
                aria-label="Sub-task due date"
                className="min-h-[40px] w-[140px] px-2 text-xs sm:h-7 sm:min-h-0 sm:w-[126px] sm:text-[11px]"
              />
              {subDueDate && (
                <button
                  type="button"
                  onClick={() => setSubDueDate("")}
                  title="Clear date"
                  className="ml-0.5 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Quick priority */}
            <Select
              value={subPriority}
              onValueChange={setSubPriority}
              disabled={creatingSubtask}
            >
              <SelectTrigger
                aria-label="Sub-task priority"
                className="min-h-[40px] w-[104px] cursor-pointer px-2 text-xs sm:h-7 sm:min-h-0 sm:w-[92px] sm:text-[11px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUBTASK_PRIORITY_OPTIONS.map((p) => (
                  <SelectItem
                    key={p}
                    value={p}
                    className="cursor-pointer text-xs"
                  >
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isQuickDateAfterParent && !addSubtaskError && (
            <p className="flex items-center gap-1.5 px-0.5 text-[11px] text-amber-700 dark:text-amber-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                This is after the parent task&apos;s due date (
                {formatIsoToDDMMYYYY(parentDueDateIso)}).
              </span>
            </p>
          )}

          {addSubtaskError && (
            <p className="flex items-center gap-1.5 px-0.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{addSubtaskError}</span>
            </p>
          )}
        </form>
      )}
    </div>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent
          showCloseButton={false}
          onEscapeKeyDown={(e) => {
            if (mentionMenuOpenRef.current) {
              e.preventDefault();
            }
          }}
          className={responsiveDialogClass(
            isSubtaskView
              ? "sm:max-w-[680px] lg:max-w-[740px]"
              : "sm:max-w-[680px] lg:max-w-[1080px]",
          )}
        >
          {/* ======================================================
              FIXED HEADER (WITH BREADCRUMB FOR SUB-TASKS)
          ====================================================== */}
          <DialogHeader className="shrink-0 space-y-2 border-b border-border bg-background px-4 py-3 text-left sm:px-6 sm:py-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1.5">
                {isSubtaskView && displayTask.parentTitle && (
                  <nav
                    aria-label="Task breadcrumb"
                    className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    {displayTask.canViewParent && displayTask.parentTaskId ? (
                      <button
                        type="button"
                        onClick={() =>
                          setCurrentTaskId(displayTask.parentTaskId!)
                        }
                        className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary/10 motion-reduce:transition-none"
                      >
                        <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {displayTask.parentTitle}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 font-medium text-muted-foreground">
                        <CornerDownRight className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {displayTask.parentTitle}
                        </span>
                      </span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    <span className="font-medium text-foreground">
                      Sub-task
                    </span>
                  </nav>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="break-words text-base font-semibold leading-snug sm:text-xl">
                    {displayTask.title}
                  </DialogTitle>
                  {isSubtaskView && (
                    <Badge
                      variant="secondary"
                      className="text-[10px] font-medium"
                    >
                      Sub-task
                    </Badge>
                  )}
                  {loadingDetail && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" />
                  )}
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close task details"
                className="h-11 w-11 shrink-0 cursor-pointer rounded-lg text-muted-foreground hover:text-foreground sm:h-8 sm:w-8"
              >
                <X className="h-5 w-5 sm:h-4 sm:w-4" />
              </Button>
            </div>
          </DialogHeader>

          {/* ======================================================
              BODY: TWO-COLUMN ON DESKTOP, STACKED ON MOBILE
          ====================================================== */}
          {isSubtaskView ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              {detailError && !loadingDetail && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                  <span className="flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {detailError}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 cursor-pointer text-xs"
                    onClick={() => void fetchDetail(activeTaskId)}
                  >
                    Retry
                  </Button>
                </div>
              )}
              {detailsAndActivityContent}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:overflow-hidden">
              {/* Left pane: task details + comments/history */}
              <div className="px-4 py-4 sm:px-6 sm:py-5 lg:min-h-0 lg:overflow-y-auto lg:border-r">
                {detailsAndActivityContent}
              </div>

              {/* Right pane: sub-tasks */}
              <div className="border-t bg-muted/15 px-4 py-4 sm:px-6 sm:py-5 lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden lg:border-t-0">
                {subtasksPanelContent}
              </div>
            </div>
          )}

          {/* ======================================================
              FIXED FOOTER ACTIONS
          ====================================================== */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-4 py-3 sm:px-6">
            <div className="min-w-0 text-xs text-muted-foreground">
              {isSubtaskView &&
              displayTask.canViewParent &&
              displayTask.parentTaskId ? (
                <button
                  type="button"
                  onClick={() => setCurrentTaskId(displayTask.parentTaskId!)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 font-medium text-primary hover:underline sm:min-h-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Back to parent</span>
                </button>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                variant="outline"
                onClick={onClose}
              >
                Close
              </Button>
              {(detail ? detail.canEditTask !== false : true) && (
                <Button
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                  onClick={handleEditClick}
                >
                  Edit Task
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!subtaskToDelete}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSubtaskToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete sub-task?</AlertDialogTitle>
            <AlertDialogDescription>
              {subtaskToDelete ? (
                <>
                  Delete &ldquo;{subtaskToDelete.title}&rdquo;?
                  {subtaskToDelete.commentCount &&
                  subtaskToDelete.commentCount > 0
                    ? ` ${subtaskToDelete.commentCount} comment${subtaskToDelete.commentCount === 1 ? "" : "s"} will also be permanently deleted.`
                    : ""}{" "}
                  This action cannot be undone.
                </>
              ) : (
                "This action cannot be undone."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="cursor-pointer"
              disabled={deletingSubtask}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-red-600 text-white hover:bg-red-700"
              disabled={deletingSubtask}
              onClick={() => void confirmDeleteSubtask()}
            >
              {deletingSubtask ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
