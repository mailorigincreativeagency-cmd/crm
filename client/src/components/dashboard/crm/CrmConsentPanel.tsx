import { useCallback, useEffect, useState } from "react";
import { Loader2, ShieldAlert, ShieldCheck, Plus } from "lucide-react";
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
import { SurfaceCard, responsiveDialogClass } from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type ConsentChannel,
  type ConsentLog,
  type ConsentStatus,
} from "@/services/crm.service";
import { formatDateTime } from "./crmUi";

interface CrmConsentPanelProps {
  entityType: "LEAD" | "CONTACT";
  entityId: string;
  consentStatus?: ConsentStatus;
  dndCall?: boolean;
  dndWhatsapp?: boolean;
  dndEmail?: boolean;
  onUpdated?: () => void | Promise<void>;
}

export function CrmDndBadges({
  consentStatus,
  dndCall,
  dndWhatsapp,
  dndEmail,
}: {
  consentStatus?: ConsentStatus;
  dndCall?: boolean;
  dndWhatsapp?: boolean;
  dndEmail?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {consentStatus === "GRANTED" && (
        <Badge
          variant="outline"
          className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          Consent Granted
        </Badge>
      )}
      {consentStatus === "WITHDRAWN" && (
        <Badge
          variant="outline"
          className="border-rose-200 bg-rose-50 text-[10px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
        >
          Consent Withdrawn
        </Badge>
      )}
      {dndCall && (
        <Badge variant="outline" className="border-rose-200 bg-rose-50 text-[10px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          DND Call
        </Badge>
      )}
      {dndWhatsapp && (
        <Badge variant="outline" className="border-rose-200 bg-rose-50 text-[10px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          DND WhatsApp
        </Badge>
      )}
      {dndEmail && (
        <Badge variant="outline" className="border-rose-200 bg-rose-50 text-[10px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          DND Email
        </Badge>
      )}
    </div>
  );
}

export function CrmConsentPanel({
  entityType,
  entityId,
  consentStatus = "UNKNOWN",
  dndCall = false,
  dndWhatsapp = false,
  dndEmail = false,
  onUpdated,
}: CrmConsentPanelProps) {
  const [logs, setLogs] = useState<ConsentLog[]>([]);
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<ConsentChannel>("ALL");
  const [status, setStatus] = useState<"GRANTED" | "WITHDRAWN">("GRANTED");
  const [purpose, setPurpose] = useState("");
  const [source, setSource] = useState("manual");
  const [proofNote, setProofNote] = useState("");
  const [saving, setSaving] = useState(false);

  const loadLogs = useCallback(async () => {
    try {
      setLogs(await crmService.listConsentLogs(entityType, entityId));
    } catch {
      // non-fatal
    }
  }, [entityType, entityId]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await crmService.recordConsent({
        entityType,
        entityId,
        channel,
        status,
        purpose: purpose.trim() || null,
        source: source.trim() || null,
        proofNote: proofNote.trim() || null,
      });
      setLogs(res.logs);
      setOpen(false);
      setPurpose("");
      setProofNote("");
      toast.success("Consent preference recorded.");
      if (onUpdated) await onUpdated();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to record consent."));
    } finally {
      setSaving(false);
    }
  };

  const hasDnd = dndCall || dndWhatsapp || dndEmail || consentStatus === "WITHDRAWN";

  return (
    <SurfaceCard className="space-y-3 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {hasDnd ? (
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          )}
          <h2 className="text-base font-semibold text-foreground">
            Consent &amp; DND
          </h2>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
          className="cursor-pointer gap-1"
        >
          <Plus className="h-3.5 w-3.5" />
          Update
        </Button>
      </div>

      <CrmDndBadges
        consentStatus={consentStatus}
        dndCall={dndCall}
        dndWhatsapp={dndWhatsapp}
        dndEmail={dndEmail}
      />
      {consentStatus === "UNKNOWN" && !dndCall && !dndWhatsapp && !dndEmail && (
        <p className="text-xs text-muted-foreground">
          No explicit consent recorded yet.
        </p>
      )}

      {logs.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          {logs.slice(0, 5).map((log) => (
            <div key={log.id} className="rounded-lg bg-muted/40 p-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-medium text-foreground">
                  {log.channel} · {log.status}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {formatDateTime(log.capturedAt)}
                </span>
              </div>
              {(log.purpose || log.source || log.proofNote) && (
                <div className="mt-0.5 text-muted-foreground">
                  {[log.purpose, log.source, log.proofNote]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Record Consent / DND</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={handleSave}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5 block text-xs">Channel</Label>
                  <Select
                    value={channel}
                    onValueChange={(v) => setChannel(v as ConsentChannel)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All channels</SelectItem>
                      <SelectItem value="CALL">Call</SelectItem>
                      <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                      <SelectItem value="EMAIL">Email</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5 block text-xs">Status</Label>
                  <Select
                    value={status}
                    onValueChange={(v) =>
                      setStatus(v as "GRANTED" | "WITHDRAWN")
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="GRANTED">Granted (allow)</SelectItem>
                      <SelectItem value="WITHDRAWN">Withdrawn (DND)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Source</Label>
                <Input
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="e.g. website_form, phone_call"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Purpose (optional)</Label>
                <Input
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Counselling follow-up"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Proof Note (optional)</Label>
                <Textarea
                  value={proofNote}
                  onChange={(e) => setProofNote(e.target.value)}
                  rows={2}
                  placeholder="Form link, call timestamp, or opt-out note..."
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
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SurfaceCard>
  );
}
