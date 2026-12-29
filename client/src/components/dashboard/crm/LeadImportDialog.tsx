import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
import { responsiveDialogClass } from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type ImportConfirmResult,
  type ImportDuplicateMode,
  type ImportLogRow,
  type ImportParseResult,
  type ImportPreviewResult,
} from "@/services/crm.service";
import { formatDateTime } from "./crmUi";
import { useCrmConfig } from "@/hooks/useCrmConfig";

const FIELD_LABELS: Record<string, string> = {
  fullName: "Full Name *",
  companyName: "Company Name",
  email: "Email",
  phone: "Phone",
  altPhone: "Alternate Phone",
  city: "City",
  state: "State",
  dob: "Date of Birth",
  guardianName: "Guardian Name",
  guardianRelation: "Guardian Relation",
  guardianPhone: "Guardian Phone",
  guardianEmail: "Guardian Email",
  lastQualification: "Last Qualification",
  boardUniversity: "Board / University",
  passingYear: "Passing Year",
  marksPercent: "Marks / %",
  service: "Service",
  courseLevel: "Course Level",
  intakeYear: "Intake Year",
  preferredCollege: "Preferred College",
  preferredCity: "Preferred City",
  budget: "Budget (INR)",
  designation: "Designation",
  industry: "Industry",
  companySize: "Company Size",
  requirement: "Requirement",
  expectedValue: "Expected Value (INR)",
  expectedCloseDate: "Expected Close Date",
  clientAccount: "Client Account",
  preferredLanguage: "Preferred Language",
  callOutcome: "Call Outcome",
  callbackAt: "Callback Time",
  callAttempts: "Call Attempts",
  nextFollowUpAt: "Next Follow-up",
  source: "Source",
  status: "Status",
  notes: "Notes",
};

type Step = "upload" | "map" | "preview" | "done" | "history";

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function LeadImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void | Promise<void>;
}) {
  const [step, setStep] = useState<Step>("upload");
  const [busy, setBusy] = useState(false);

  const [parsed, setParsed] = useState<ImportParseResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>("SKIP");
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [result, setResult] = useState<ImportConfirmResult | null>(null);
  const [logs, setLogs] = useState<ImportLogRow[]>([]);
  const { verticalType, terminology } = useCrmConfig();

  const fieldLabel = (field: string) => {
    if (field === "fullName" && verticalType === "EDUCATION") return "Student Name *";
    if (field === "phone" && verticalType === "EDUCATION") return "Phone *";
    if (field === "service") return terminology.service;
    return FIELD_LABELS[field] || parsed?.customFieldLabels?.[field] || field;
  };

  useEffect(() => {
    if (!open) return;
    setStep("upload");
    setParsed(null);
    setMapping({});
    setDuplicateMode("SKIP");
    setPreview(null);
    setResult(null);
  }, [open]);

  const handleDownloadTemplate = async (format: "csv" | "xlsx") => {
    try {
      const blob = await crmService.downloadImportTemplate(format);
      const stem =
        verticalType === "EDUCATION"
          ? "origin-crm-students-template"
          : verticalType === "BPO"
            ? "origin-crm-bpo-leads-template"
            : "origin-crm-leads-template";
      saveBlob(blob, `${stem}.${format}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to download template."));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const data = await crmService.parseLeadImport(file);
      setParsed(data);
      setMapping(data.suggestedMapping || {});
      setStep("map");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not parse uploaded file."));
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!parsed) return;
    if (!mapping.fullName) {
      toast.error("Please map a column to Full Name.");
      return;
    }
    setBusy(true);
    try {
      const data = await crmService.previewLeadImport({
        uploadId: parsed.uploadId,
        mapping,
        duplicateMode,
      });
      setPreview(data);
      setStep("preview");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Preview failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      const data = await crmService.confirmLeadImport({
        uploadId: parsed.uploadId,
        mapping,
        duplicateMode,
      });
      setResult(data);
      setStep("done");
      toast.success(`Imported ${data.importedCount} new lead(s).`);
      await onImported();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Import failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!result) return;
    try {
      const blob = await crmService.downloadImportErrorReport(result.logId);
      saveBlob(blob, `lead-import-errors-${result.logId.slice(0, 8)}.csv`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not download error report."));
    }
  };

  const openHistory = async () => {
    setBusy(true);
    try {
      setLogs(await crmService.listImportLogs());
      setStep("history");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load import history."));
    } finally {
      setBusy(false);
    }
  };

  const stepTitle: Record<Step, string> = {
    upload: "Import Leads (CSV / Excel)",
    map: "Match Columns",
    preview: "Preview & Validate",
    done: "Import Complete",
    history: "Import History",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-2xl")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle>{stepTitle[step]}</DialogTitle>
            {step === "upload" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void openHistory()}
                className="cursor-pointer gap-1 text-xs"
              >
                <History className="h-3.5 w-3.5" />
                History
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {step === "upload" && (
            <>
              <div className="rounded-xl border-2 border-dashed border-border bg-muted/20 p-6 text-center">
                <FileSpreadsheet className="mx-auto h-10 w-10 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium text-foreground">
                  Upload a .csv or .xlsx file
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Max 5 MB · Up to 10,000 rows · Consent is never set automatically
                </p>
                <label className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:min-h-[36px]">
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  Choose File
                  <input
                    type="file"
                    accept=".csv,.xlsx"
                    className="hidden"
                    disabled={busy}
                    onChange={(e) => void handleFileChange(e)}
                  />
                </label>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                <p className="text-xs font-medium text-foreground">
                  Download sample template
                </p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownloadTemplate("csv")}
                    className="min-h-[40px] cursor-pointer gap-1.5 sm:min-h-[34px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV Template
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownloadTemplate("xlsx")}
                    className="min-h-[40px] cursor-pointer gap-1.5 sm:min-h-[34px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Excel (.xlsx) Template
                  </Button>
                </div>
              </div>
            </>
          )}

          {step === "map" && parsed && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">{parsed.fileType}</Badge>
                <span className="font-medium text-foreground">{parsed.fileName}</span>
                <span>· {parsed.totalRows.toLocaleString()} row(s)</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {parsed.mappableFields.map((field) => (
                  <div key={field}>
                    <Label className="mb-1 block text-xs">
                      {fieldLabel(field)}
                    </Label>
                    <Select
                      value={mapping[field] || "__skip__"}
                      onValueChange={(v) =>
                        setMapping((prev) => {
                          const next = { ...prev };
                          if (v === "__skip__") delete next[field];
                          else next[field] = v;
                          return next;
                        })
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__skip__">— Skip —</SelectItem>
                        {parsed.headers.map((h) => (
                          <SelectItem key={h} value={h}>
                            {h}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <Label className="mb-1.5 block text-xs font-medium">
                  Duplicate handling (matched by email or phone)
                </Label>
                <Select
                  value={duplicateMode}
                  onValueChange={(v) =>
                    setDuplicateMode(v as ImportDuplicateMode)
                  }
                >
                  <SelectTrigger className="w-full sm:w-[280px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SKIP">
                      Skip duplicates (default)
                    </SelectItem>
                    <SelectItem value="UPDATE">
                      Update existing (never overwrite with blanks)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {step === "preview" && preview && (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-border p-3 text-center">
                  <div className="text-lg font-semibold tabular-nums">
                    {preview.totalRows.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Total</div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
                  <div className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {preview.validNewCount.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    New
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-center dark:border-amber-900 dark:bg-amber-950/30">
                  <div className="text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    {preview.duplicateCount.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    Duplicates ({preview.duplicateMode === "UPDATE" ? "update" : "skip"})
                  </div>
                </div>
                <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 text-center dark:border-rose-900 dark:bg-rose-950/30">
                  <div className="text-lg font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                    {preview.errorCount.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-300">
                    Errors
                  </div>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Showing first {preview.previewRows.length} rows. Consent/DND is never set automatically during import.
              </p>

              <div className="space-y-2">
                {preview.previewRows.map((row) => (
                  <div
                    key={row.rowNumber}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">
                        Row {row.rowNumber}: {row.fullName || "(empty)"}
                      </span>
                      <div className="truncate text-muted-foreground">
                        {[row.email, row.phone, row.city, row.service]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                      {row.reason && (
                        <div className="mt-0.5 text-rose-600 dark:text-rose-400">
                          {row.reason}
                        </div>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        row.action === "CREATE"
                          ? "border-emerald-200 text-emerald-700"
                          : row.action === "ERROR"
                            ? "border-rose-200 text-rose-700"
                            : "border-amber-200 text-amber-700"
                      }
                    >
                      {row.action}
                    </Badge>
                  </div>
                ))}
              </div>
            </>
          )}

          {step === "done" && result && (
            <div className="space-y-4 py-2 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <div>
                <h3 className="text-base font-semibold">Import Finished</h3>
                <p className="text-xs text-muted-foreground">
                  {result.fileName} · {(result.durationMs / 1000).toFixed(2)}s
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-border p-3">
                  <div className="text-lg font-semibold tabular-nums text-emerald-700">
                    {result.importedCount}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Added</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-lg font-semibold tabular-nums text-blue-700">
                    {result.updatedCount}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Updated</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-lg font-semibold tabular-nums text-amber-700">
                    {result.skippedCount}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Skipped</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-lg font-semibold tabular-nums text-rose-700">
                    {result.errorCount}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Errors</div>
                </div>
              </div>
              {result.hasErrorReport && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleDownloadErrors()}
                  className="cursor-pointer gap-1.5"
                >
                  <AlertCircle className="h-4 w-4 text-rose-600" />
                  Download Error Report (CSV)
                </Button>
              )}
            </div>
          )}

          {step === "history" && (
            <div className="space-y-2.5">
              {logs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No lead imports yet.
                </p>
              ) : (
                logs.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-lg border border-border p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {l.fileName}
                      </span>
                      <Badge variant="secondary">{l.fileType}</Badge>
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      {l.importedBy?.name || "Unknown"} · {formatDateTime(l.createdAt)} · Mode: {l.duplicateMode}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-3 tabular-nums">
                      <span>Total: {l.totalRows}</span>
                      <span className="text-emerald-700">Added: {l.importedCount}</span>
                      <span className="text-blue-700">Updated: {l.updatedCount}</span>
                      <span className="text-amber-700">Skipped: {l.skippedCount}</span>
                      <span className="text-rose-700">Errors: {l.errorCount}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/40 px-4 py-3 sm:rounded-b-xl sm:px-6">
          {step === "upload" && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              Close
            </Button>
          )}
          {step === "history" && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep("upload")}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              Back
            </Button>
          )}
          {step === "map" && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("upload")}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={busy || !mapping.fullName}
                onClick={() => void handlePreview()}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Preview &amp; Validate
              </Button>
            </>
          )}
          {step === "preview" && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("map")}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirm Import
              </Button>
            </>
          )}
          {step === "done" && (
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
