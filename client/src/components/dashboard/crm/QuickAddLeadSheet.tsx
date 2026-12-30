import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Save, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  crmService,
  getApiErrorMessage,
  type CrmUserRef,
  type LeadSource,
} from "@/services/crm.service";
import { useCrmConfig } from "@/hooks/useCrmConfig";
import {
  EDUCATION_CURRENT_STATUS_OPTIONS,
  INDIA_STATES,
  INDIA_STATES_CITIES,
} from "@/data/indiaLocations";
import { LEAD_SOURCE_OPTIONS } from "./crmUi";

interface QuickAddState {
  fullName: string;
  phone: string;
  email: string;
  altPhone: string;
  state: string;
  city: string;
  service: string;
  currentStatus: string;
  schoolCollege: string;
  age: string;
  source: LeadSource;
  medium: string;
  campaign: string;
  ownerId: string;
}

const INITIAL_QUICK_FORM: QuickAddState = {
  fullName: "",
  phone: "",
  email: "",
  altPhone: "",
  state: "",
  city: "",
  service: "",
  currentStatus: "",
  schoolCollege: "",
  age: "",
  source: "WEBSITE",
  medium: "",
  campaign: "",
  ownerId: "",
};

export function QuickAddLeadSheet({
  open,
  onOpenChange,
  owners,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owners: CrmUserRef[];
  onSaved: () => void | Promise<void>;
}) {
  const { verticalType, services: verticalServices, terminology } = useCrmConfig();
  const isEdu = verticalType === "EDUCATION";
  const nameRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState<QuickAddState>(INITIAL_QUICK_FORM);
  const [saving, setSaving] = useState(false);
  const [saveMode, setSaveMode] = useState<"close" | "new">("close");
  const [dupWarning, setDupWarning] = useState<{
    duplicate: boolean;
    matchedBy: string[];
    matchName: string | null;
    matchStatus: string | null;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setForm(INITIAL_QUICK_FORM);
      setDupWarning(null);
      setTimeout(() => nameRef.current?.focus(), 100);
    }
  }, [open]);

  // Live privacy-safe duplicate warning (email / phone / altPhone)
  useEffect(() => {
    if (!open) return;
    const phoneDigits = form.phone.replace(/\D/g, "");
    const altDigits = form.altPhone.replace(/\D/g, "");
    const emailTrim = form.email.trim();
    const shouldCheck =
      phoneDigits.length >= 7 ||
      altDigits.length >= 7 ||
      (emailTrim.includes("@") && emailTrim.includes("."));

    if (!shouldCheck) {
      setDupWarning(null);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await crmService.checkLeadDuplicate({
          phone: phoneDigits.length >= 7 ? form.phone : undefined,
          altPhone: altDigits.length >= 7 ? form.altPhone : undefined,
          email: emailTrim.includes("@") ? emailTrim : undefined,
        });
        if (res.duplicate) {
          setDupWarning({
            duplicate: true,
            matchedBy: res.matchedBy,
            matchName: res.match?.fullName ?? null,
            matchStatus: res.match?.status ?? null,
          });
        } else {
          setDupWarning(null);
        }
      } catch {
        // non-fatal preview check
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [open, form.phone, form.altPhone, form.email]);

  const citySuggestions = form.state ? INDIA_STATES_CITIES[form.state] || [] : [];

  const submitLead = async (mode: "close" | "new") => {
    if (!form.fullName.trim()) {
      toast.error(isEdu ? "Student name is required." : "Full name is required.");
      nameRef.current?.focus();
      return;
    }
    const phoneDigits = form.phone.replace(/\D/g, "");
    const emailTrim = form.email.trim();
    if (phoneDigits.length < 5 && !emailTrim) {
      toast.error("Please enter either a mobile number or an email address.");
      return;
    }
    if (form.phone.trim() && phoneDigits.length < 5) {
      toast.error("Mobile number must contain at least 5 digits.");
      return;
    }
    const ageVal = form.age.trim() ? parseInt(form.age, 10) : null;
    if (ageVal !== null && (!Number.isFinite(ageVal) || ageVal < 1 || ageVal > 120)) {
      toast.error("Enter a valid age (1–120).");
      return;
    }

    setSaveMode(mode);
    setSaving(true);
    try {
      await crmService.createLead({
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        email: emailTrim || null,
        altPhone: form.altPhone.trim() || null,
        state: form.state.trim() || null,
        city: form.city.trim() || null,
        service: form.service.trim() || null,
        ...(isEdu
          ? {
              currentStatus: form.currentStatus.trim() || null,
              schoolCollege: form.schoolCollege.trim() || null,
              age: ageVal,
            }
          : {}),
        source: form.source,
        medium: form.medium.trim() || null,
        campaign: form.campaign.trim() || null,
        status: "NEW", // Starts as "Untouched"
        ownerId: form.ownerId || undefined,
      });
      toast.success(`${terminology.lead} added as Untouched.`);
      await onSaved();
      if (mode === "new") {
        setForm((prev) => ({
          ...INITIAL_QUICK_FORM,
          source: prev.source,
          medium: prev.medium,
          campaign: prev.campaign,
          ownerId: prev.ownerId,
        }));
        setDupWarning(null);
        setTimeout(() => nameRef.current?.focus(), 50);
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to add lead."));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitLead("close");
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
      >
        <SheetHeader className="shrink-0 border-b border-border bg-background px-5 py-4 pr-12">
          <SheetTitle className="flex items-center gap-2 text-base">
            <UserPlus className="h-4 w-4 text-primary" />
            Quick add {isEdu ? "student lead" : "lead"}
          </SheetTitle>
          <SheetDescription className="text-xs">
            Starts as <span className="font-medium text-foreground">Untouched</span>. Mobile or email is required (not both).
          </SheetDescription>
        </SheetHeader>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {dupWarning?.duplicate && (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <div className="font-semibold">
                    Possible duplicate ({dupWarning.matchedBy.join(" & ")})
                  </div>
                  <div className="mt-0.5">
                    {dupWarning.matchName
                      ? `Matches "${dupWarning.matchName}"${dupWarning.matchStatus ? ` (${dupWarning.matchStatus === "NEW" ? "Untouched" : dupWarning.matchStatus})` : ""}.`
                      : "A record with this contact detail already exists in your workspace."}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">
                  {isEdu ? "Student Name *" : "Full Name *"}
                </Label>
                <Input
                  ref={nameRef}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder={isEdu ? "e.g. Aarav Sample" : "e.g. Rohan Mehta"}
                  required
                />
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">Mobile</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98..."
                />
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">Email</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="name@example.com"
                />
              </div>

              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">Alternate Mobile</Label>
                <Input
                  value={form.altPhone}
                  onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                  placeholder="Optional backup number"
                />
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">State</Label>
                <Input
                  list="qa-india-states"
                  value={form.state}
                  onChange={(e) => {
                    const nextState = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      state: nextState,
                      city: nextState !== prev.state ? "" : prev.city,
                    }));
                  }}
                  placeholder="Select or type state..."
                />
                <datalist id="qa-india-states">
                  {INDIA_STATES.map((st) => (
                    <option key={st} value={st} />
                  ))}
                </datalist>
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">City</Label>
                <Input
                  list="qa-india-cities"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder={form.state ? "Select or type city..." : "Choose state first..."}
                />
                <datalist id="qa-india-cities">
                  {citySuggestions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">
                  {isEdu ? "Course of Interest" : terminology.service}
                </Label>
                <Input
                  list="qa-service-options"
                  value={form.service}
                  onChange={(e) => setForm({ ...form, service: e.target.value })}
                  placeholder={isEdu ? "e.g. MBA, B.Tech, BBA" : "Select or type..."}
                />
                {verticalServices.length > 0 && (
                  <datalist id="qa-service-options">
                    {verticalServices.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
              </div>

              {isEdu && (
                <>
                  <div>
                    <Label className="mb-1.5 block text-xs">Current Status</Label>
                    <Input
                      list="qa-edu-status-options"
                      value={form.currentStatus}
                      onChange={(e) =>
                        setForm({ ...form, currentStatus: e.target.value })
                      }
                      placeholder="e.g. Studying in 12th"
                    />
                    <datalist id="qa-edu-status-options">
                      {EDUCATION_CURRENT_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-xs">Age</Label>
                    <Input
                      type="number"
                      min={1}
                      max={120}
                      value={form.age}
                      onChange={(e) => setForm({ ...form, age: e.target.value })}
                      placeholder="e.g. 19"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="mb-1.5 block text-xs">School / College</Label>
                    <Input
                      value={form.schoolCollege}
                      onChange={(e) =>
                        setForm({ ...form, schoolCollege: e.target.value })
                      }
                      placeholder="Current or last attended school/college"
                    />
                  </div>
                </>
              )}

              <div>
                <Label className="mb-1.5 block text-xs">Source</Label>
                <Select
                  value={form.source}
                  onValueChange={(v) => setForm({ ...form, source: v as LeadSource })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAD_SOURCE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">Medium</Label>
                <Input
                  value={form.medium}
                  onChange={(e) => setForm({ ...form, medium: e.target.value })}
                  placeholder="e.g. Organic, Paid, Flyer"
                />
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">Campaign</Label>
                <Input
                  value={form.campaign}
                  onChange={(e) => setForm({ ...form, campaign: e.target.value })}
                  placeholder="e.g. Admissions 2026"
                />
              </div>

              <div>
                <Label className="mb-1.5 block text-xs">
                  {isEdu ? "Counsellor / Owner" : "Owner"}
                </Label>
                <Select
                  value={form.ownerId || "__default__"}
                  onValueChange={(v) =>
                    setForm({ ...form, ownerId: v === "__default__" ? "" : v })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Assign to me" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">Assign to me</SelectItem>
                    {owners.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <SheetFooter className="mt-0 shrink-0 flex-col gap-2 border-t border-border bg-muted/30 px-5 py-3.5 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void submitLead("new")}
              className="min-h-[42px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
            >
              {saving && saveMode === "new" && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Save and Add New
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="min-h-[42px] w-full cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
            >
              {saving && saveMode === "close" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
