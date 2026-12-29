import { useCallback, useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import {
  AlertTriangle,
  Download,
  Eye,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  ATTACHMENT_ACCEPT_ATTR,
  extractAttachmentError,
  formatFileSize,
  getAttachmentAbsoluteUrl,
  taskAttachmentsService,
  type TaskAttachmentItem,
  type TaskAttachmentsResponse,
} from "@/services/task-attachments.service";

interface UploadEntry {
  key: string;
  name: string;
  size: number;
  progress: number;
  status: "uploading" | "error" | "cancelled";
  error?: string;
  controller: AbortController;
}

interface TaskAttachmentsSectionProps {
  taskId: string;
  onChanged?: () => void;
}

function getFileIcon(item: TaskAttachmentItem) {
  const mime = item.mimeType.toLowerCase();
  if (mime.startsWith("image/")) return ImageIcon;
  if (mime.startsWith("audio/")) return FileAudio;
  if (mime.startsWith("video/")) return FileVideo;
  if (mime === "application/zip" || item.extension === "zip") return FileArchive;
  if (
    item.extension === "xls" ||
    item.extension === "xlsx" ||
    item.extension === "ods" ||
    item.extension === "csv"
  ) {
    return FileSpreadsheet;
  }
  return FileText;
}

function formatCreatedAt(raw: string): string {
  try {
    return format(new Date(raw), "d MMM, h:mm a");
  } catch {
    return "";
  }
}

export function TaskAttachmentsSection({
  taskId,
  onChanged,
}: TaskAttachmentsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<TaskAttachmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [uploads, setUploads] = useState<UploadEntry[]>([]);
  const [previewItem, setPreviewItem] = useState<TaskAttachmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskAttachmentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fetchAttachments = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await taskAttachmentsService.list(taskId);
      setData(res);
    } catch (err: any) {
      setError(extractAttachmentError(err, "Failed to load attachments."));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setUploads([]);
    setPreviewItem(null);
    setDeleteTarget(null);
    void fetchAttachments();
  }, [fetchAttachments]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    if (!data || !data.canUpload || !data.uploadsEnabled) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const { maxFilesPerTask, maxBytesPerFile, maxBytesPerTask } = data.limits;
    let remainingSlots = maxFilesPerTask - data.count;
    let runningBytes = data.totalBytes;

    for (const file of files) {
      const ext = file.name.includes(".")
        ? file.name.split(".").pop()!.toLowerCase()
        : "";
      if (!ext || !ALLOWED_ATTACHMENT_EXTENSIONS.includes(ext)) {
        toast.error(`"${file.name}" is not an allowed file type.`);
        continue;
      }
      if (file.size <= 0) {
        toast.error(`"${file.name}" is empty.`);
        continue;
      }
      if (file.size > maxBytesPerFile) {
        toast.error(
          `"${file.name}" exceeds the ${formatFileSize(maxBytesPerFile)} limit.`,
        );
        continue;
      }
      if (remainingSlots <= 0) {
        toast.error(`Maximum ${maxFilesPerTask} files per task reached.`);
        break;
      }
      if (runningBytes + file.size > maxBytesPerTask) {
        toast.error(
          `Uploading "${file.name}" would exceed the ${formatFileSize(maxBytesPerTask)} per-task limit.`,
        );
        continue;
      }

      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      setUploads((prev) => [
        ...prev,
        {
          key,
          name: file.name,
          size: file.size,
          progress: 0,
          status: "uploading",
          controller,
        },
      ]);

      try {
        const updated = await taskAttachmentsService.uploadFile(
          taskId,
          file,
          (percent) => {
            setUploads((prev) =>
              prev.map((u) => (u.key === key ? { ...u, progress: percent } : u)),
            );
          },
          controller.signal,
        );
        setData(updated);
        remainingSlots = updated.limits.maxFilesPerTask - updated.count;
        runningBytes = updated.totalBytes;
        setUploads((prev) => prev.filter((u) => u.key !== key));
        toast.success(`Uploaded "${file.name}"`);
        onChanged?.();
      } catch (err: any) {
        const cancelled =
          err?.code === "ERR_CANCELED" ||
          err?.name === "CanceledError" ||
          controller.signal.aborted;
        if (cancelled) {
          setUploads((prev) => prev.filter((u) => u.key !== key));
          toast.info(`Cancelled "${file.name}"`);
        } else {
          const msg = extractAttachmentError(err, "Upload failed.");
          setUploads((prev) =>
            prev.map((u) =>
              u.key === key ? { ...u, status: "error", error: msg } : u,
            ),
          );
          toast.error(`"${file.name}": ${msg}`);
        }
      }
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!data?.canUpload || !data?.uploadsEnabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleDownload = async (item: TaskAttachmentItem) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    try {
      await taskAttachmentsService.downloadBlob(item);
    } catch (err: any) {
      toast.error(extractAttachmentError(err, "Failed to download file."));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await taskAttachmentsService.remove(deleteTarget.id);
      if (previewItem?.id === deleteTarget.id) setPreviewItem(null);
      setDeleteTarget(null);
      await fetchAttachments();
      onChanged?.();
      toast.success("Attachment deleted");
    } catch (err: any) {
      toast.error(extractAttachmentError(err, "Failed to delete attachment."));
    } finally {
      setDeleting(false);
    }
  };

  const limits = data?.limits;
  const storagePct =
    limits && limits.maxBytesPerTask > 0
      ? Math.min(100, Math.round(((data?.totalBytes || 0) * 100) / limits.maxBytesPerTask))
      : 0;

  return (
    <section className="space-y-3 border-t pt-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-muted-foreground" />
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Attachments
          </span>
          {data && (
            <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">
              {data.count} / {data.limits.maxFilesPerTask}
            </Badge>
          )}
        </div>
        {data && (
          <span className="text-[11px] text-muted-foreground">
            {formatFileSize(data.totalBytes)} /{" "}
            {formatFileSize(data.limits.maxBytesPerTask)}
          </span>
        )}
      </div>

      {/* Progress usage bar when files exist */}
      {data && data.totalBytes > 0 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              storagePct >= 90
                ? "bg-rose-500"
                : storagePct >= 70
                  ? "bg-amber-500"
                  : "bg-blue-600 dark:bg-blue-500",
            )}
            style={{ width: `${storagePct}%` }}
          />
        </div>
      )}

      {/* Production storage disabled warning */}
      {data && !data.uploadsEnabled && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {data.uploadsDisabledReason ||
              "File uploads are currently unavailable on this server."}
          </span>
        </div>
      )}

      {/* Drag-and-drop Upload Zone */}
      {data?.canUpload && data.uploadsEnabled && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-3.5 text-center transition-colors sm:flex-row sm:justify-between sm:text-left",
            isDragging
              ? "border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/40"
              : "border-border bg-muted/20 hover:bg-muted/35",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <UploadCloud className="h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 text-xs">
              <p className="font-medium text-foreground">
                Drop files here or click Browse
              </p>
              <p className="text-[11px] text-muted-foreground">
                Max 25 MB/file · Images, PDF, Office, TXT, CSV, ZIP, Audio, Video
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 cursor-pointer text-xs"
            disabled={data.count >= data.limits.maxFilesPerTask}
            onClick={() => fileInputRef.current?.click()}
          >
            Browse
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT_ATTR}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleFilesSelected(e.target.files);
            }}
          />
        </div>
      )}

      {/* Active / Failed Uploads */}
      {uploads.length > 0 && (
        <div className="space-y-2">
          {uploads.map((u) => (
            <div
              key={u.key}
              className="rounded-lg border bg-card px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">{u.name}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {u.status === "uploading" ? `${u.progress}%` : "Failed"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (u.status === "uploading") {
                        u.controller.abort();
                      } else {
                        setUploads((prev) => prev.filter((x) => x.key !== u.key));
                      }
                    }}
                    className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={u.status === "uploading" ? "Cancel upload" : "Dismiss"}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {u.status === "uploading" ? (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all dark:bg-blue-500"
                    style={{ width: `${u.progress}%` }}
                  />
                </div>
              ) : (
                u.error && (
                  <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                    {u.error}
                  </p>
                )
              )}
            </div>
          ))}
        </div>
      )}

      {/* File List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading attachments...
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          <span>{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 cursor-pointer text-xs"
            onClick={() => void fetchAttachments()}
          >
            Retry
          </Button>
        </div>
      ) : data && data.items.length === 0 ? (
        <p className="rounded-lg border border-dashed py-3 text-center text-xs text-muted-foreground">
          No attachments yet.
        </p>
      ) : (
        <div className="space-y-1.5">
          {data?.items.map((item) => {
            const Icon = getFileIcon(item);
            const fullUrl = getAttachmentAbsoluteUrl(item.url);
            return (
              <div
                key={item.id}
                className="flex min-w-0 flex-wrap items-center gap-2.5 rounded-lg border bg-card p-2 transition-colors hover:bg-muted/30 sm:flex-nowrap"
              >
                {/* Thumbnail or Icon */}
                {item.isImage ? (
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-md border bg-muted"
                    title={`Preview ${item.originalName}`}
                  >
                    <img
                      src={fullUrl}
                      alt={item.originalName}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                )}

                {/* Meta */}
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      item.isInlinePreviewable
                        ? setPreviewItem(item)
                        : void handleDownload(item)
                    }
                    className="block max-w-full cursor-pointer truncate text-left text-xs font-medium text-foreground hover:text-blue-600 dark:hover:text-blue-400"
                    title={item.originalName}
                  >
                    {item.originalName}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>{formatFileSize(item.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <UserAvatar
                        name={item.uploaderName}
                        avatar={item.uploaderAvatar}
                        size="xs"
                      />
                      <span className="max-w-[110px] truncate">
                        {item.uploaderName}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCreatedAt(item.createdAt)}</span>
                  </div>
                </div>

                {/* Actions */}
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  {item.isInlinePreviewable && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 cursor-pointer"
                      title="Preview"
                      onClick={() => setPreviewItem(item)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 cursor-pointer"
                    title="Download"
                    disabled={downloadingId === item.id}
                    onClick={() => void handleDownload(item)}
                  >
                    {downloadingId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  {item.canDelete && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      title="Delete attachment"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal (Images, PDF, Audio, Video) */}
      <Dialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
      >
        <DialogContent className="flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[780px]">
          <DialogHeader className="shrink-0 flex-row items-center justify-between gap-2 border-b px-4 py-3 pr-12 text-left">
            <DialogTitle className="min-w-0 truncate text-sm font-semibold">
              {previewItem?.originalName}
            </DialogTitle>
            {previewItem && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 cursor-pointer gap-1.5 text-xs"
                onClick={() => void handleDownload(previewItem)}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
            )}
          </DialogHeader>
          <div className="flex min-h-[200px] flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
            {previewItem && (() => {
              const url = getAttachmentAbsoluteUrl(previewItem.url);
              if (previewItem.mimeType.startsWith("image/")) {
                return (
                  <img
                    src={url}
                    alt={previewItem.originalName}
                    className="max-h-[70vh] max-w-full rounded-md object-contain"
                  />
                );
              }
              if (previewItem.mimeType === "application/pdf") {
                return (
                  <iframe
                    src={url}
                    title={previewItem.originalName}
                    className="h-[70vh] w-full rounded-md border bg-white"
                  />
                );
              }
              if (previewItem.mimeType.startsWith("audio/")) {
                return (
                  <audio controls src={url} className="w-full max-w-md">
                    Your browser does not support audio playback.
                  </audio>
                );
              }
              if (previewItem.mimeType.startsWith("video/")) {
                return (
                  <video
                    controls
                    src={url}
                    className="max-h-[70vh] w-full rounded-md bg-black"
                  >
                    Your browser does not support video playback.
                  </video>
                );
              }
              return null;
            })()}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete attachment?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete &ldquo;{deleteTarget?.originalName}&rdquo;? This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" disabled={deleting}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-rose-600 text-white hover:bg-rose-700"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
