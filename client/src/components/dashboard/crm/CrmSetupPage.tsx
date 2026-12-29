import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Check,
  GraduationCap,
  Headphones,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
} from "../shared";
import {
  crmService,
  getApiErrorMessage,
  type AssignmentRule,
  type CrmSetupConfig,
  type CrmUserRef,
  type CustomFieldDef,
  type CustomFieldType,
  type LeadStage,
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

  const [leadStages, setLeadStages] = useState<LeadStage[]>([]);
  const [newStageLabel, setNewStageLabel] = useState("");
  const [newStageColor, setNewStageColor] = useState("#3b82f6");

  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [cfLabel, setCfLabel] = useState("");
  const [cfType, setCfType] = useState<CustomFieldType>("TEXT");
  const [cfOptions, setCfOptions] = useState("");
  const [cfRequired, setCfRequired] = useState(false);

  const [rules, setRules] = useState<AssignmentRule[]>([]);
  const [owners, setOwners] = useState<CrmUserRef[]>([]);
  const [ruleName, setRuleName] = useState("");
  const [ruleSource, setRuleSource] = useState("ALL");
  const [ruleService, setRuleService] = useState("");
  const [ruleCity, setRuleCity] = useState("");
  const [ruleAssignees, setRuleAssignees] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, st, cf, rl, own] = await Promise.all([
        crmService.getSetup(),
        crmService.listLeadStages().catch(() => [] as LeadStage[]),
        crmService.listCustomFields().catch(() => [] as CustomFieldDef[]),
        crmService.listAssignmentRules().catch(() => [] as AssignmentRule[]),
        crmService.listOwners().catch(() => [] as CrmUserRef[]),
      ]);
      setConfig(data);
      setSelected(data.verticalType);
      setServices(data.services);
      setLeadStages(st);
      setCustomFields(cf);
      setRules(rl);
      setOwners(own);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to load CRM setup."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSelectVertical = (vt: VerticalType) => {
    setSelected(vt);
    if (config?.presets?.[vt]) setServices(config.presets[vt].defaultServices);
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

  const handleAddStage = async () => {
    if (!newStageLabel.trim()) return;
    try {
      await crmService.createLeadStage({
        label: newStageLabel.trim(),
        color: newStageColor,
      });
      setNewStageLabel("");
      setLeadStages(await crmService.listLeadStages());
      toast.success("Lead stage added.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to add stage."));
    }
  };

  const handleMoveStage = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= leadStages.length) return;
    const ids = leadStages.map((s) => s.id);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    try {
      setLeadStages(await crmService.reorderLeadStages(ids));
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to reorder stages."));
    }
  };

  const handleToggleStage = async (s: LeadStage) => {
    try {
      await crmService.updateLeadStage(s.id, { isActive: !s.isActive });
      setLeadStages(await crmService.listLeadStages());
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to update stage."));
    }
  };

  const handleAddCustomField = async () => {
    if (!cfLabel.trim()) return;
    try {
      await crmService.createCustomField({
        label: cfLabel.trim(),
        fieldType: cfType,
        options:
          cfType === "DROPDOWN"
            ? cfOptions.split(",").map((x) => x.trim()).filter(Boolean)
            : [],
        isRequired: cfRequired,
      });
      setCfLabel("");
      setCfOptions("");
      setCfRequired(false);
      setCustomFields(await crmService.listCustomFields());
      toast.success("Custom field added.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to add custom field."));
    }
  };

  const handleDeleteCustomField = async (id: string) => {
    try {
      await crmService.deleteCustomField(id);
      setCustomFields(await crmService.listCustomFields());
      toast.success("Custom field removed.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to remove custom field."));
    }
  };

  const handleAddRule = async () => {
    if (!ruleName.trim()) {
      toast.error("Rule name is required.");
      return;
    }
    try {
      await crmService.createAssignmentRule({
        name: ruleName.trim(),
        matchSource: ruleSource !== "ALL" ? ruleSource : null,
        matchService: ruleService.trim() || null,
        matchCity: ruleCity.trim() || null,
        assigneeIds: ruleAssignees,
      });
      setRuleName("");
      setRuleSource("ALL");
      setRuleService("");
      setRuleCity("");
      setRuleAssignees([]);
      setRules(await crmService.listAssignmentRules());
      toast.success("Assignment rule created.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to create rule."));
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await crmService.deleteAssignmentRule(id);
      setRules(await crmService.listAssignmentRules());
      toast.success("Rule deleted.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete rule."));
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
        description="Configure your business vertical, custom lead stages, custom fields, and round-robin assignment rules."
      />

      {/* Vertical Selector */}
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
            </button>
          );
        })}
      </div>

      {/* Services */}
      <SurfaceCard className="space-y-4 p-4 sm:p-6">
        <h2 className="text-base font-semibold text-foreground">
          {activePreset.terminology.service} Options
        </h2>
        <div className="flex flex-wrap gap-2">
          {services.map((svc) => (
            <Badge key={svc} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs font-normal">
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
          />
          <Button type="button" variant="outline" onClick={addService} className="cursor-pointer gap-1">
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={applyDefaultStages}
            onCheckedChange={(v) => setApplyDefaultStages(Boolean(v))}
          />
          Apply preset stages to the deal pipeline on save
        </label>
        <div className="flex justify-end">
          <Button onClick={() => void handleSave()} disabled={saving} className="cursor-pointer">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Vertical Setup
          </Button>
        </div>
      </SurfaceCard>

      {/* Custom Lead Stages */}
      <SurfaceCard className="space-y-4 p-4 sm:p-6">
        <h2 className="text-base font-semibold text-foreground">Custom Lead Stages</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={newStageLabel}
            onChange={(e) => setNewStageLabel(e.target.value)}
            placeholder="e.g. Counselling Done"
          />
          <Input
            type="color"
            value={newStageColor}
            onChange={(e) => setNewStageColor(e.target.value)}
            className="h-9 w-16 cursor-pointer p-1"
          />
          <Button type="button" variant="outline" onClick={() => void handleAddStage()} className="cursor-pointer gap-1">
            <Plus className="h-4 w-4" />
            Add Stage
          </Button>
        </div>
        <div className="space-y-2">
          {leadStages.map((s, idx) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: s.color || "#64748b" }} />
                <span className={s.isActive ? "font-medium" : "text-muted-foreground line-through"}>{s.label}</span>
                <Badge variant="outline" className="text-[10px]">{s.slug}</Badge>
                {!s.isActive && <Badge variant="secondary" className="text-[10px]">Disabled</Badge>}
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" disabled={idx === 0} onClick={() => void handleMoveStage(idx, -1)} className="h-8 w-8 cursor-pointer"><ArrowUp className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" disabled={idx === leadStages.length - 1} onClick={() => void handleMoveStage(idx, 1)} className="h-8 w-8 cursor-pointer"><ArrowDown className="h-3.5 w-3.5" /></Button>
                {!s.isDefault && !s.isConverted && (
                  <Button variant="outline" size="sm" onClick={() => void handleToggleStage(s)} className="cursor-pointer text-xs">
                    {s.isActive ? "Disable" : "Enable"}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </SurfaceCard>

      {/* Custom Lead Fields */}
      <SurfaceCard className="space-y-4 p-4 sm:p-6">
        <h2 className="text-base font-semibold text-foreground">Custom Lead Fields</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input value={cfLabel} onChange={(e) => setCfLabel(e.target.value)} placeholder="Field label (e.g. Intake)" />
          <Select value={cfType} onValueChange={(v) => setCfType(v as CustomFieldType)}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TEXT">Text</SelectItem>
              <SelectItem value="NUMBER">Number</SelectItem>
              <SelectItem value="DATE">Date</SelectItem>
              <SelectItem value="DROPDOWN">Dropdown</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" onClick={() => void handleAddCustomField()} className="cursor-pointer gap-1">
            <Plus className="h-4 w-4" />
            Add Field
          </Button>
        </div>
        {cfType === "DROPDOWN" && (
          <Input value={cfOptions} onChange={(e) => setCfOptions(e.target.value)} placeholder="Options (comma-separated, e.g. Jan, May, Sep)" />
        )}
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <Checkbox checked={cfRequired} onCheckedChange={(v) => setCfRequired(Boolean(v))} />
          Required when adding a new lead
        </label>
        <div className="space-y-2">
          {customFields.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs">
              <div>
                <span className="font-medium text-foreground">{f.label}</span>{" "}
                <Badge variant="secondary" className="text-[10px]">{f.fieldType}</Badge>{" "}
                {f.isRequired && <Badge variant="outline" className="text-[10px]">Required</Badge>}
                {f.options.length > 0 && <div className="mt-0.5 text-muted-foreground">Options: {f.options.join(", ")}</div>}
              </div>
              <Button variant="ghost" size="icon" onClick={() => void handleDeleteCustomField(f.id)} className="h-8 w-8 cursor-pointer hover:text-rose-600">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </SurfaceCard>

      {/* Round-Robin Assignment Rules */}
      <SurfaceCard className="space-y-4 p-4 sm:p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">Round-Robin Assignment Rules</h2>
          <p className="text-xs text-muted-foreground">
            Automatically assign new &amp; imported leads. Inactive users are skipped; if none are active, leads remain unassigned.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Rule name (e.g. Mumbai Website Leads)" />
          <Select value={ruleSource} onValueChange={setRuleSource}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Any source</SelectItem>
              <SelectItem value="WEBSITE">Website</SelectItem>
              <SelectItem value="REFERRAL">Referral</SelectItem>
              <SelectItem value="OUTBOUND">Outbound</SelectItem>
              <SelectItem value="SOCIAL">Social</SelectItem>
              <SelectItem value="OTHER">Other</SelectItem>
            </SelectContent>
          </Select>
          <Input value={ruleService} onChange={(e) => setRuleService(e.target.value)} placeholder="Service match (optional)" />
          <Input value={ruleCity} onChange={(e) => setRuleCity(e.target.value)} placeholder="City match (optional)" />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Assignees (round-robin order)</Label>
          <div className="flex flex-wrap gap-3">
            {owners.map((u) => {
              const checked = ruleAssignees.includes(u.id);
              return (
                <label key={u.id} className="flex cursor-pointer items-center gap-1.5 text-xs">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(v) =>
                      setRuleAssignees((prev) =>
                        v ? [...prev, u.id] : prev.filter((id) => id !== u.id),
                      )
                    }
                  />
                  {u.name}
                </label>
              );
            })}
          </div>
        </div>
        <Button type="button" variant="outline" onClick={() => void handleAddRule()} className="cursor-pointer gap-1">
          <Plus className="h-4 w-4" />
          Add Rule
        </Button>
        <div className="space-y-2">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs">
              <div>
                <div className="font-medium text-foreground">{r.name}</div>
                <div className="text-muted-foreground">
                  {[r.matchSource && `Source: ${r.matchSource}`, r.matchService && `Service: ${r.matchService}`, r.matchCity && `City: ${r.matchCity}`].filter(Boolean).join(" · ") || "Matches all leads"} · {r.assigneeIds.length} assignee(s)
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => void handleDeleteRule(r.id)} className="h-8 w-8 cursor-pointer hover:text-rose-600">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </SurfaceCard>
    </div>
  );
}
