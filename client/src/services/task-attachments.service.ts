import apiClient from "@/api/client";

export interface TaskAttachmentItem {
  id: string;
  taskId: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  uploadedById: string | null;
  uploaderName: string;
  uploaderAvatar: string | null;
  isImage: boolean;
  isInlinePreviewable: boolean;
  url: string;
  downloadUrl: string;
  canDelete: boolean;
  createdAt: string;
}

export interface TaskAttachmentsResponse {
  items: TaskAttachmentItem[];
  count: number;
  totalBytes: number;
  limits: {
    maxFilesPerTask: number;
    maxBytesPerFile: number;
    maxBytesPerTask: number;
    maxWorkspaceBytes: number;
    workspaceBytesUsed: number;
  };
  canUpload: boolean;
  uploadsEnabled: boolean;
  uploadsDisabledReason: string | null;
}

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  "jpg", "jpeg", "png", "webp", "gif",
  "pdf",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp",
  "txt", "csv",
  "zip",
  "mp3", "wav", "m4a", "ogg", "aac",
  "mp4", "webm", "mov",
];

export const ATTACHMENT_ACCEPT_ATTR = ALLOWED_ATTACHMENT_EXTENSIONS.map(
  (e) => `.${e}`,
).join(",");

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getAttachmentAbsoluteUrl(relativePath: string): string {
  const base = String(apiClient.defaults.baseURL || "")
    .replace(/\/api\/?$/, "")
    .replace(/\/+$/, "");
  if (relativePath.startsWith("http://") || relativePath.startsWith("https://")) {
    return relativePath;
  }
  return `${base}${relativePath.startsWith("/") ? relativePath : `/${relativePath}`}`;
}

export function extractAttachmentError(err: any, fallback: string): string {
  const raw = err?.response?.data?.error;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw.message === "string") return raw.message;
  return err?.message || fallback;
}

export const taskAttachmentsService = {
  list: async (taskId: string): Promise<TaskAttachmentsResponse> => {
    const res = await apiClient.get(`/tasks/${taskId}/attachments`);
    return res.data.data;
  },

  uploadFile: async (
    taskId: string,
    file: File,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<TaskAttachmentsResponse> => {
    const formData = new FormData();
    formData.append("files", file);

    const res = await apiClient.post(`/tasks/${taskId}/attachments`, formData, {
      timeout: 180_000, // 3 min for 25 MB uploads on slower connections
      signal,
      onUploadProgress: (evt) => {
        if (evt.total && evt.total > 0) {
          onProgress(Math.min(100, Math.round((evt.loaded * 100) / evt.total)));
        }
      },
    });
    return res.data.data;
  },

  remove: async (attachmentId: string): Promise<void> => {
    await apiClient.delete(`/tasks/attachments/${attachmentId}`);
  },

  downloadBlob: async (item: TaskAttachmentItem): Promise<void> => {
    const res = await apiClient.get(`/tasks/attachments/${item.id}/file?download=1`, {
      responseType: "blob",
      timeout: 180_000,
    });
    const blobUrl = URL.createObjectURL(res.data);
    try {
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = item.originalName || "download";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
    }
  },
};
