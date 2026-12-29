import React, { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Loader2,
  ShieldCheck,
  Trash2,
  RefreshCw,
  AlertTriangle,
  MessageSquare,
  Power,
  Users,
  Clock,
} from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { SurfaceCard } from "@/components/dashboard/shared";
import { toast } from "sonner";

interface McpConnection {
  id: string;
  tokenFamilyId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar: string | null;
  appName: string;
  scope: string;
  isOwn: boolean;
  connectedAt: string;
  lastUsedAt: string | null;
  accessExpiresAt: string;
}

interface McpSettings {
  workspaceId: string;
  globalEnabled: boolean;
  globalWritesEnabled: boolean;
  mcpEnabled: boolean;
  allowTaskComments: boolean;
  writesEnabled: boolean;
  effectiveEnabled: boolean;
  effectiveWritesEnabled: boolean;
  updatedById: string | null;
  updatedAt: string | null;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function ConnectedAiApps() {
  const { user } = useAuthStore();
  const isAdmin = Boolean(user?.permissions?.includes("user_management"));

  const [connections, setConnections] = useState<McpConnection[]>([]);
  const [settings, setSettings] = useState<McpSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<McpConnection | null>(
    null,
  );
  const [disconnecting, setDisconnecting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const requests: Promise<any>[] = [apiClient.get("/mcp/connections")];
      if (isAdmin) requests.push(apiClient.get("/mcp/settings"));
      const [connRes, setRes] = await Promise.all(requests);
      setConnections(connRes.data?.data || []);
      if (setRes?.data?.data) setSettings(setRes.data.data);
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Could not load connected AI apps.",
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleSetting = async (
    key: "mcpEnabled" | "allowTaskComments" | "writesEnabled",
    value: boolean,
  ) => {
    setSavingKey(key);
    try {
      const res = await apiClient.patch("/mcp/settings", { [key]: value });
      setSettings(res.data?.data || null);
      toast.success(
        key === "mcpEnabled"
          ? value
            ? "AI app connections enabled for this workspace."
            : "AI app connections disabled for this workspace."
          : key === "writesEnabled"
            ? value
              ? "AI app write actions enabled for this workspace."
              : "AI app write actions disabled for this workspace."
            : value
              ? "AI apps can now read task comments."
              : "AI apps can no longer read task comments.",
      );
    } catch (err: any) {
      toast.error(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Failed to update AI app setting.",
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    setDisconnecting(true);
    try {
      await apiClient.delete(`/mcp/connections/${disconnectTarget.id}`);
      setConnections((prev) => prev.filter((c) => c.id !== disconnectTarget.id));
      toast.success(`Disconnected "${disconnectTarget.appName}".`);
      setDisconnectTarget(null);
    } catch (err: any) {
      toast.error(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Failed to disconnect AI app.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const ownConnections = connections.filter((c) => c.isOwn);
  const otherConnections = connections.filter((c) => !c.isOwn);

  return (
    <SurfaceCard className="overflow-hidden">
      <CardHeader className="border-b border-border bg-muted/30 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Bot className="h-4 w-4 text-primary" />
              Connected AI Apps
            </CardTitle>
            <CardDescription>
              Read-only MCP connections authorized for your Origin CRM account.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
            disabled={loading}
            className="min-h-[44px] shrink-0 cursor-pointer gap-1.5 sm:min-h-[36px]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
            />
            Refresh
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 p-4 sm:p-6">
        {loading && !settings && connections.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
            Loading connected AI apps…
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadData()}
              className="min-h-[44px] shrink-0 cursor-pointer sm:min-h-[36px]"
            >
              Retry
            </Button>
          </div>
        ) : (
          <>
            {/* Admin Workspace Controls */}
            {isAdmin && settings && (
              <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    Workspace Admin Controls
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      className={
                        settings.globalEnabled
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                          : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }
                    >
                      Server: {settings.globalEnabled ? "On" : "Off (MCP_ENABLED)"}
                    </Badge>
                    <Badge
                      className={
                        settings.globalWritesEnabled
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                          : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }
                    >
                      Writes: {settings.globalWritesEnabled ? "Allowed" : "Off (MCP_WRITES_ENABLED)"}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                        <Power className="h-3.5 w-3.5 text-muted-foreground" />
                        Enable AI apps for this workspace
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Default is off. Both the server setting and this toggle must
                        be on for AI apps to connect or read data.
                      </p>
                    </div>
                    <div className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end sm:min-h-0 sm:min-w-0">
                      <Switch
                        checked={settings.mcpEnabled}
                        disabled={savingKey === "mcpEnabled"}
                        onCheckedChange={(checked) =>
                          void handleToggleSetting("mcpEnabled", checked)
                        }
                        aria-label="Enable AI apps for this workspace"
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                        <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                        Let AI apps read task comments
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Default is off. When enabled, connected AI apps can read
                        comments on tasks the user is already allowed to view.
                      </p>
                    </div>
                    <div className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end sm:min-h-0 sm:min-w-0">
                      <Switch
                        checked={settings.allowTaskComments}
                        disabled={savingKey === "allowTaskComments"}
                        onCheckedChange={(checked) =>
                          void handleToggleSetting("allowTaskComments", checked)
                        }
                        aria-label="Let AI apps read task comments"
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                        <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" />
                        Allow AI app write actions
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Default is off. Both MCP_WRITES_ENABLED and this toggle
                        must be on (and the user must grant write access) for
                        creating/updating tasks, commenting (no @everyone),
                        events, or applying for leave.
                      </p>
                    </div>
                    <div className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end sm:min-h-0 sm:min-w-0">
                      <Switch
                        checked={settings.writesEnabled}
                        disabled={savingKey === "writesEnabled"}
                        onCheckedChange={(checked) =>
                          void handleToggleSetting("writesEnabled", checked)
                        }
                        aria-label="Allow AI app write actions"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* User's own connected AI apps */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Your connected apps ({ownConnections.length})
              </h3>
              {ownConnections.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                  No AI apps are currently connected to your account.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {ownConnections.map((conn) => (
                    <div
                      key={conn.id}
                      className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Bot className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="break-words font-medium text-foreground">
                              {conn.appName}
                            </p>
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              {conn.scope || "mcp:read"}
                            </Badge>
                          </div>
                          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              Connected {formatDateTime(conn.connectedAt)}
                            </span>
                            <span>Last used: {formatDateTime(conn.lastUsedAt)}</span>
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDisconnectTarget(conn)}
                        className="min-h-[44px] w-full shrink-0 cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30 sm:min-h-[36px] sm:w-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Disconnect
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Admin view: Other workspace members' connected AI apps */}
            {isAdmin && (
              <div className="space-y-3 pt-1">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Users className="h-4 w-4 text-muted-foreground" />
                  Other workspace members ({otherConnections.length})
                </h3>
                {otherConnections.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-5 text-center text-sm text-muted-foreground">
                    No other members have connected AI apps in this workspace.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {otherConnections.map((conn) => (
                      <div
                        key={conn.id}
                        className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <UserAvatar
                            name={conn.userName}
                            avatar={conn.userAvatar}
                            size="sm"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="break-words font-medium text-foreground">
                                {conn.appName}
                              </p>
                              <Badge variant="secondary" className="font-mono text-[11px]">
                                {conn.scope || "mcp:read"}
                              </Badge>
                            </div>
                            <p className="break-words text-xs text-foreground/80">
                              {conn.userName} ({conn.userEmail})
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Last used: {formatDateTime(conn.lastUsedAt)}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setDisconnectTarget(conn)}
                          className="min-h-[44px] w-full shrink-0 cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30 sm:min-h-[36px] sm:w-auto"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Disconnect
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>

      <AlertDialog
        open={Boolean(disconnectTarget)}
        onOpenChange={(open) => {
          if (!open && !disconnecting) setDisconnectTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect AI app?</AlertDialogTitle>
            <AlertDialogDescription>
              {disconnectTarget
                ? `This will immediately revoke "${disconnectTarget.appName}"'s access${
                    disconnectTarget.isOwn
                      ? " to your account"
                      : ` for ${disconnectTarget.userName}`
                  }. It will need to be re-authorized to connect again.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={disconnecting}
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={disconnecting}
              onClick={(e) => {
                e.preventDefault();
                void handleDisconnect();
              }}
              className="min-h-[44px] cursor-pointer bg-destructive text-white hover:bg-destructive/90 sm:min-h-[36px]"
            >
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SurfaceCard>
  );
}
