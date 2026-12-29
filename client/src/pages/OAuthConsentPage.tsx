import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ShieldCheck,
  ShieldAlert,
  Bot,
  CheckCircle2,
  XCircle,
  Loader2,
  Building2,
  Lock,
  AlertTriangle,
} from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SurfaceCard } from "@/components/dashboard/shared";
import { toast } from "sonner";

interface ConsentWorkspace {
  id: string;
  name: string;
  roleName: string;
  mcpEnabled: boolean;
  allowTaskComments: boolean;
  writesEnabled: boolean;
  effectiveEnabled: boolean;
  effectiveWritesEnabled: boolean;
}

interface ConsentDetails {
  requestId: string;
  clientName: string;
  clientKind: "cimd" | "dcr" | "manual";
  isVerified: boolean;
  redirectHost: string;
  scopes: string[];
  globalEnabled: boolean;
  globalWritesEnabled: boolean;
  expiresAt: string;
  workspaces: ConsentWorkspace[];
}

function isSafeRedirectTarget(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export default function OAuthConsentPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const requestId = searchParams.get("request_id") || "";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<ConsentDetails | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>("");
  const [allowWrite, setAllowWrite] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);

  const loadDetails = useCallback(async () => {
    if (!requestId) {
      setError("Missing authorization request ID. Please start again from your AI app.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get(`/mcp/consent/${encodeURIComponent(requestId)}`);
      const data = res.data?.data as ConsentDetails;
      setDetails(data);
      const enabledWs = data.workspaces.find((w) => w.effectiveEnabled);
      const activeMatch = data.workspaces.find(
        (w) => w.id === user?.activeWorkspaceId && w.effectiveEnabled,
      );
      setSelectedWorkspaceId(
        activeMatch?.id ||
          enabledWs?.id ||
          user?.activeWorkspaceId ||
          data.workspaces[0]?.id ||
          "",
      );
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Could not load this authorization request.",
      );
    } finally {
      setLoading(false);
    }
  }, [requestId, user?.activeWorkspaceId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const selectedWs = details?.workspaces.find((w) => w.id === selectedWorkspaceId);

  const handleDecision = async (approve: boolean) => {
    if (!details) return;
    setSubmitting(approve ? "approve" : "deny");
    try {
      const res = await apiClient.post(
        `/mcp/consent/${encodeURIComponent(details.requestId)}/decision`,
        {
          approve,
          workspaceId: selectedWorkspaceId || undefined,
          allowWrite: Boolean(approve && selectedWs?.effectiveWritesEnabled && allowWrite),
        },
      );
      const redirectUrl = res.data?.data?.redirectUrl as string | undefined;
      if (!redirectUrl || !isSafeRedirectTarget(redirectUrl)) {
        throw new Error("Invalid redirect destination received from server.");
      }
      window.location.assign(redirectUrl);
    } catch (err: any) {
      toast.error(
        err.response?.data?.message ||
          err.response?.data?.error ||
          err.message ||
          "Failed to submit your decision.",
      );
      setSubmitting(null);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-muted/30 px-3 py-6 sm:px-6">
      <div className="w-full max-w-lg min-w-0 space-y-4">
        <div className="flex items-center justify-center gap-2 text-sm font-semibold text-foreground">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Bot className="h-4 w-4" />
          </div>
          <span>TaskFlow AI Connection</span>
        </div>

        <SurfaceCard className="overflow-hidden">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary motion-reduce:animate-none" />
              <p className="text-sm text-muted-foreground">
                Loading authorization request…
              </p>
            </div>
          ) : error || !details ? (
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">Unable to authorize app</p>
                  <p className="text-sm break-words opacity-90">
                    {error || "This request could not be found."}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]"
                onClick={() => navigate("/dashboard")}
              >
                Back to Dashboard
              </Button>
            </div>
          ) : (
            <div className="space-y-5 p-4 sm:p-6">
              {/* App Identity */}
              <div className="space-y-2 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Bot className="h-6 w-6" />
                </div>
                <h1 className="break-words text-xl font-semibold text-foreground">
                  {details.clientName}
                </h1>
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  wants read-only access to your TaskFlow account
                  {user?.email ? ` (${user.email})` : ""}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {details.isVerified ? (
                    <Badge className="gap-1 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verified metadata
                    </Badge>
                  ) : (
                    <Badge className="gap-1 bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Unverified third-party app
                    </Badge>
                  )}
                  <Badge variant="outline" className="max-w-full truncate font-mono text-xs">
                    {details.redirectHost}
                  </Badge>
                </div>
              </div>

              {!details.isVerified && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="min-w-0 break-words">
                    This app registered dynamically and has not been verified by
                    TaskFlow. Only approve if you recognize{" "}
                    <span className="font-mono font-medium">
                      {details.redirectHost}
                    </span>
                    .
                  </p>
                </div>
              )}

              {/* Workspace Picker */}
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5" />
                  Workspace
                </Label>
                <Select
                  value={selectedWorkspaceId}
                  onValueChange={setSelectedWorkspaceId}
                  disabled={Boolean(submitting)}
                >
                  <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                    <SelectValue placeholder="Choose a workspace" />
                  </SelectTrigger>
                  <SelectContent>
                    {details.workspaces.map((ws) => (
                      <SelectItem key={ws.id} value={ws.id}>
                        <span className="flex items-center gap-2">
                          <span className="truncate">{ws.name}</span>
                          <span className="text-xs text-muted-foreground">
                            ({ws.roleName})
                          </span>
                          {!ws.effectiveEnabled && (
                            <span className="text-xs text-amber-600 dark:text-amber-400">
                              • Disabled
                            </span>
                          )}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedWs && !selectedWs.effectiveEnabled && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    {!details.globalEnabled
                      ? "AI app integration is currently turned off on the server."
                      : "AI app connections are disabled for this workspace. An Admin can enable them in Settings."}
                  </p>
                </div>
              )}

              {/* Read-only Permissions Summary */}
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-foreground">
                    Requested access
                  </p>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {selectedWs?.effectiveWritesEnabled && allowWrite
                      ? "mcp:read mcp:write"
                      : "mcp:read"}
                  </Badge>
                </div>
                <ul className="space-y-2 text-sm text-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      View your tasks, sub-tasks, My Day, teams, and workspace
                      member names
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      View your private calendar events, work schedule, holidays,
                      own leaves, and leave balances
                    </span>
                  </li>
                  {selectedWs?.allowTaskComments ? (
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        Read task comments (enabled by your workspace Admin)
                      </span>
                    </li>
                  ) : (
                    <li className="flex items-start gap-2 text-muted-foreground">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Cannot read task comments (disabled by Admin)</span>
                    </li>
                  )}
                  <li className="flex items-start gap-2 text-muted-foreground">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Cannot delete records, approve leaves, process payments,
                      change users/roles, punch in/out, download attachments, or
                      read activity logs & notifications
                    </span>
                  </li>
                </ul>
              </div>

              {/* Separate Read vs Read+Write consent choice (only when Admin & server enable writes) */}
              {selectedWs?.effectiveWritesEnabled ? (
                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 dark:border-amber-900/60 dark:bg-amber-950/20">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                    Access level (default: Read-only)
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setAllowWrite(false)}
                      className={`min-h-[44px] cursor-pointer rounded-lg border p-3 text-left text-xs transition-colors ${
                        !allowWrite
                          ? "border-primary bg-background ring-1 ring-primary"
                          : "border-border bg-background/70 hover:bg-background"
                      }`}
                    >
                      <p className="font-semibold text-foreground">Read-only</p>
                      <p className="mt-0.5 text-muted-foreground">
                        Safe viewing only (mcp:read)
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowWrite(true)}
                      className={`min-h-[44px] cursor-pointer rounded-lg border p-3 text-left text-xs transition-colors ${
                        allowWrite
                          ? "border-amber-600 bg-background ring-1 ring-amber-600"
                          : "border-border bg-background/70 hover:bg-background"
                      }`}
                    >
                      <p className="font-semibold text-foreground">Read & Write</p>
                      <p className="mt-0.5 text-muted-foreground">
                        Create/update tasks, comment (no @everyone), events, apply leave
                      </p>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Actions */}
              <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(submitting)}
                  onClick={() => void handleDecision(false)}
                  className="min-h-[44px] w-full cursor-pointer sm:min-h-[40px] sm:w-auto"
                >
                  {submitting === "deny" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : null}
                  Deny
                </Button>
                <Button
                  type="button"
                  disabled={
                    Boolean(submitting) ||
                    !selectedWs ||
                    !selectedWs.effectiveEnabled
                  }
                  onClick={() => void handleDecision(true)}
                  className="min-h-[44px] w-full cursor-pointer sm:min-h-[40px] sm:w-auto"
                >
                  {submitting === "approve" ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : null}
                  {selectedWs?.effectiveWritesEnabled && allowWrite
                    ? "Allow read & write"
                    : "Allow read access"}
                </Button>
              </div>
              <p className="text-center text-[11px] text-muted-foreground">
                You can disconnect this app anytime from Settings → Connected AI Apps.
              </p>
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
