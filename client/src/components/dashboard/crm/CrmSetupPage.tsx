import { useEffect, useState } from "react";
import {
  Briefcase,
  Check,
  GraduationCap,
  Headphones,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type CrmSetupConfig,
  type VerticalType,
} from "@/services/crm.service";
import { notifyCrmSetupUpdated } from "@/hooks/useCrmConfig";

const VERTICAL_ICONS: Record<VerticalType, typeof Briefcase> = {
  EDUCATION: GraduationCap,
  SALES: Briefcase,
  BPO: Headphones,
};

export default function CrmSetupPage() {
  const [config, setConfig] = useState<CrmSetupConfig | null>(null);
  const [selected, setSelected] = useState<VerticalType>("SALES");
  const [services, setServices] = useState<string[]>([]);
  const [newService, setNewService] = useState("");
  const [applyDefaultStages, setApplyDefaultStages] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await crmService.getSetup();
      setConfig(data);
      setSelected(data.verticalType);
      setServices(data.services);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load CRM setup."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSelectVertical = (vt: VerticalType) => {
    setSelected(vt);
    if (config?.presets?.[vt]) {
      setServices(config.presets[vt].defaultServices);
    }
  };

  const addService = () => {
    const trimmed = newService.trim();
    if (!trimmed) return;
    if (services.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setNewService("");
      return;
    }
    setServices((prev) => [...prev, trimmed]);
    setNewService("");
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await crmService.updateSetup({
        verticalType: selected,
        services,
        applyDefaultStages,
      });
      setConfig(updated);
      setServices(updated.services);
      setApplyDefaultStages(false);
      notifyCrmSetupUpdated();
      toast.success("CRM setup updated.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save CRM setup."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SurfaceCard>
        <LoadingState rows={4} variant="cards" />
      </SurfaceCard>
    );
  }

  if (error || !config) {
    return (
      <SurfaceCard>
        <ErrorState message={error || "Setup unavailable."} onRetry={() => void load()} />
      </SurfaceCard>
    );
  }

  const activePreset = config.presets[selected];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 pb-8">
      <PageHeader
        title="CRM Setup"
        description="Choose your business type to tailor navigation labels, default pipeline stages, and service options."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {(["EDUCATION", "SALES", "BPO"] as VerticalType[]).map((vt) => {
          const preset = config.presets[vt];
          const Icon = VERTICAL_ICONS[vt];
          const isSelected = selected === vt;
          return (
            <button
              key={vt}
              type="button"
              onClick={() => handleSelectVertical(vt)}
              className={`flex cursor-pointer flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                isSelected
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                  : "border-border bg-background hover:bg-muted/40"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                {isSelected && (
                  <Badge className="gap-1">
                    <Check className="h-3 w-3" />
                    Selected
                  </Badge>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold text-foreground">
                {preset.label}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {preset.description}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge variant="secondary" className="text-[10px]">
                  {preset.terminology.leads}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {preset.terminology.companies}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {preset.terminology.pipeline}
                </Badge>
              </div>
            </button>
          );
        })}
      </div>

      <SurfaceCard className="space-y-4 p-4 sm:p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {activePreset.terminology.service} Options
          </h2>
          <p className="text-xs text-muted-foreground">
            Suggested values shown when creating or editing {activePreset.terminology.leads.toLowerCase()} and {activePreset.terminology.deals.toLowerCase()}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {services.map((svc) => (
            <Badge
              key={svc}
              variant="secondary"
              className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs font-normal"
            >
              <span>{svc}</span>
              <button
                type="button"
                aria-label={`Remove ${svc}`}
                onClick={() => setServices((prev) => prev.filter((x) => x !== svc))}
                className="cursor-pointer rounded-full p-0.5 hover:bg-muted-foreground/20"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={newService}
            onChange={(e) => setNewService(e.target.value)}
            placeholder={`Add ${activePreset.terminology.service.toLowerCase()}...`}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addService();
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={addService}
            className="min-h-[40px] cursor-pointer gap-1 sm:min-h-[36px]"
          >
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </div>
      </SurfaceCard>

      <SurfaceCard className="space-y-3 p-4 sm:p-6">
        <Label className="text-sm font-semibold">Default Pipeline Stages Preview</Label>
        <div className="flex flex-wrap gap-2">
          {activePreset.defaultStages.map((s) => (
            <Badge key={s.name} variant="outline" className="gap-1.5 font-normal">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.name}
            </Badge>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 pt-2 text-sm">
          <Checkbox
            checked={applyDefaultStages}
            onCheckedChange={(v) => setApplyDefaultStages(Boolean(v))}
          />
          Apply these stages to the pipeline (if deals already exist, missing stages are appended without deleting existing ones)
        </label>
      </SurfaceCard>

      <div className="flex justify-end">
        <Button
          onClick={() => void handleSave()}
          disabled={saving}
          className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px] sm:w-auto"
        >
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save CRM Setup
        </Button>
      </div>
    </div>
  );
}
