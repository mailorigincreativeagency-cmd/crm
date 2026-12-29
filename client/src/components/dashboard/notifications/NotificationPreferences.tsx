import { useCallback, useEffect, useState } from "react";
import { Loader2, Lock, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import apiClient from "@/api/client";
import { toast } from "sonner";

type EmailMode = "immediate" | "digest" | "off";

interface PrefRow {
  type: string;
  category: string;
  label: string;
  description: string;
  isEssential: boolean;
  inAppEnabled: boolean;
  emailMode: EmailMode;
}

const CATEGORY_ORDER = [
  { key: "task", title: "Tasks" },
  { key: "hr", title: "HR & Requests" },
  { key: "company", title: "Company" },
  { key: "system", title: "System" },
  { key: "direct", title: "Direct Messages" },
];

export function NotificationPreferences({
  compact = false,
  embedded = false,
}: {
  compact?: boolean;
  embedded?: boolean;
} = {}) {
  const [prefs, setPrefs] = useState<PrefRow[]>([]);
  const [digestHour, setDigestHour] = useState<number>(9);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get("/notifications/preferences");
      if (res.data?.success) {
        setPrefs(res.data.data.preferences || []);
        setDigestHour(Number(res.data.data.digestLocalHour ?? 9));
      }
    } catch {
      toast.error("Failed to load notification preferences");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateRow = (type: string, patch: Partial<PrefRow>) => {
    setPrefs((prev) =>
      prev.map((row) =>
        row.type === type && !row.isEssential ? { ...row, ...patch } : row,
      ),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiClient.put("/notifications/preferences", {
        digestLocalHour: digestHour,
        preferences: prefs
          .filter((p) => !p.isEssential)
          .map((p) => ({
            type: p.type,
            inAppEnabled: p.inAppEnabled,
            emailMode: p.emailMode,
          })),
      });
      toast.success("Notification preferences saved");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to save preferences");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading preferences...
      </div>
    );
  }

  const headerContent = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        {embedded ? (
          <p className="text-xs text-muted-foreground">
            Choose in-app alerts and email frequency (immediate, daily digest, or off). Essential system notices cannot be disabled.
          </p>
        ) : (
          <>
            <CardTitle className="text-base">Notification Preferences</CardTitle>
            <CardDescription>
              Choose in-app alerts and email frequency (immediate, daily digest, or off). Essential system notices cannot be disabled.
            </CardDescription>
          </>
        )}
      </div>
      <Button
        type="button"
        size="sm"
        onClick={() => void handleSave()}
        disabled={saving}
        className="min-h-[44px] w-full shrink-0 cursor-pointer sm:min-h-[36px] sm:w-auto"
      >
        {saving ? (
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <Save className="mr-1.5 h-3.5 w-3.5" />
        )}
        Save preferences
      </Button>
    </div>
  );

  const bodyContent = (
    <>
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium">Daily digest delivery time</p>
            <p className="text-xs text-muted-foreground">
              Sent once per day in your workspace timezone when you have digest updates.
            </p>
          </div>
          <Select
            value={String(digestHour)}
            onValueChange={(v) => setDigestHour(Number(v))}
          >
            <SelectTrigger className="min-h-[44px] w-full sm:min-h-[36px] sm:w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 24 }, (_, h) => (
                <SelectItem key={h} value={String(h)} className="min-h-[40px]">
                  {String(h).padStart(2, "0")}:00
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {CATEGORY_ORDER.map((cat) => {
          const rows = prefs.filter((p) => p.category === cat.key);
          if (rows.length === 0) return null;
          return (
            <div key={cat.key} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {cat.title}
              </h3>
              <div className="divide-y rounded-lg border">
                {rows.map((row) => (
                  <div
                    key={row.type}
                    className={
                      compact
                        ? "flex flex-col gap-3 px-3.5 py-3 sm:px-4"
                        : "flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
                    }
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{row.label}</span>
                        {row.isEssential && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <Lock className="h-2.5 w-2.5" />
                            Required
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.description}
                      </p>
                    </div>
                    <div
                      className={
                        compact
                          ? "flex flex-wrap items-center justify-between gap-3"
                          : "flex flex-wrap items-center justify-between gap-3 sm:shrink-0 sm:justify-end sm:gap-4"
                      }
                    >
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-muted-foreground sm:min-h-[36px]">
                        <span>In-app</span>
                        <Switch
                          checked={row.inAppEnabled}
                          disabled={row.isEssential}
                          onCheckedChange={(checked) =>
                            updateRow(row.type, { inAppEnabled: checked })
                          }
                        />
                      </label>
                      <Select
                        value={row.emailMode}
                        disabled={row.isEssential}
                        onValueChange={(val) =>
                          updateRow(row.type, { emailMode: val as EmailMode })
                        }
                      >
                        <SelectTrigger className="min-h-[44px] w-[150px] text-xs sm:min-h-[36px] sm:w-[140px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="immediate" className="min-h-[40px]">Immediate email</SelectItem>
                          <SelectItem value="digest" className="min-h-[40px]">Daily digest</SelectItem>
                          <SelectItem value="off" className="min-h-[40px]">Email off</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
    </>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        {headerContent}
        <div className="space-y-5">{bodyContent}</div>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>{headerContent}</CardHeader>
      <CardContent className="space-y-6">{bodyContent}</CardContent>
    </Card>
  );
}
