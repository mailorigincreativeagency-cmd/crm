import React, { useEffect, useState } from "react";
import { Loader2, ImageOff } from "lucide-react";
import apiClient from "@/api/client";

const API_FILE_PREFIX = "/api/reimbursements/files/";
const LEGACY_UPLOAD_PREFIX = "/uploads/reimbursements/";

/**
 * Converts a stored reimbursement file URL (/api/reimbursements/files/<name>,
 * legacy /uploads/reimbursements/<name>, or absolute URL) into an apiClient
 * relative path (/reimbursements/files/<name>).
 */
export function toReimbursementFileApiPath(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split("?")[0].split("#")[0];
  }

  let filename: string | null = null;
  if (pathname.startsWith(API_FILE_PREFIX)) {
    filename = pathname.slice(API_FILE_PREFIX.length);
  } else if (pathname.startsWith(LEGACY_UPLOAD_PREFIX)) {
    filename = pathname.slice(LEGACY_UPLOAD_PREFIX.length);
  } else {
    return null;
  }

  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
    return null;
  }

  return `/reimbursements/files/${encodeURIComponent(decodeURIComponent(filename))}`;
}

/**
 * Opens a protected reimbursement attachment or QR code in a new tab WITHOUT
 * triggering browser popup blockers: opens about:blank synchronously inside
 * the click event, then fetches the authenticated blob and navigates the tab.
 */
export async function openSecureReimbursementFile(
  rawUrl?: string | null,
): Promise<void> {
  if (!rawUrl) {
    throw new Error("File URL is not available.");
  }

  // Local pre-submission previews (blob: / data:) open directly
  if (rawUrl.startsWith("blob:") || rawUrl.startsWith("data:")) {
    window.open(rawUrl, "_blank", "noopener,noreferrer");
    return;
  }

  const apiPath = toReimbursementFileApiPath(rawUrl);
  if (!apiPath) {
    throw new Error("Invalid reimbursement file URL.");
  }

  // MUST happen synchronously during the user click gesture to avoid popup blockers
  const popup = window.open("about:blank", "_blank");
  if (popup) {
    try {
      popup.document.title = "Loading file...";
      popup.document.body.innerHTML =
        '<p style="font-family:sans-serif;color:#475569;padding:24px;">Loading secure file...</p>';
    } catch {
      // Ignore cross-origin document write errors
    }
    popup.opener = null;
  }

  try {
    const response = await apiClient.get(apiPath, { responseType: "blob" });
    const blob = response.data as Blob;
    const blobUrl = URL.createObjectURL(blob);

    if (popup && !popup.closed) {
      popup.location.href = blobUrl;
    } else {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    // Revoke after the new tab finishes loading/rendering the PDF or image
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (error) {
    if (popup && !popup.closed) {
      popup.close();
    }
    throw error;
  }
}

interface SecureReimbursementImageProps {
  src?: string | null;
  alt: string;
  className?: string;
}

/**
 * Displays a reimbursement image (e.g. UPI QR code):
 * - Local pre-submission previews (blob: URLs) render immediately.
 * - Protected server files load via apiClient (sending Bearer token & x-workspace-id)
 *   into a revocable object URL so private files work safely in <img> tags.
 */
export const SecureReimbursementImage: React.FC<SecureReimbursementImageProps> = ({
  src,
  alt,
  className,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setObjectUrl(null);
      setFailed(false);
      setLoading(false);
      return;
    }

    // Pre-submit local preview URLs work immediately without an API call
    if (src.startsWith("blob:") || src.startsWith("data:")) {
      setObjectUrl(src);
      setFailed(false);
      setLoading(false);
      return;
    }

    const apiPath = toReimbursementFileApiPath(src);
    if (!apiPath) {
      setObjectUrl(null);
      setFailed(true);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setFailed(false);

    apiClient
      .get(apiPath, { responseType: "blob" })
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.data as Blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (cancelled) return;
        setObjectUrl(null);
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src]);

  if (loading) {
    return (
      <div className={`flex items-center justify-center ${className ?? ""}`}>
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed || !objectUrl) {
    return (
      <div className={`flex items-center justify-center text-muted-foreground ${className ?? ""}`}>
        <ImageOff className="h-6 w-6" />
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
};
