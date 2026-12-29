import { useCallback, useEffect, useState } from "react";
import {
  crmService,
  type CrmSetupConfig,
  type VerticalTerminology,
} from "@/services/crm.service";
import { useAuthStore } from "@/stores";

const DEFAULT_TERMINOLOGY: VerticalTerminology = {
  leads: "Leads",
  lead: "Lead",
  companies: "Companies",
  company: "Company",
  contacts: "Contacts",
  contact: "Contact",
  deals: "Deals",
  deal: "Deal",
  pipeline: "Pipeline",
  service: "Service",
  budget: "Budget",
};

const UPDATE_EVENT = "origin-crm:setup-updated";

export function notifyCrmSetupUpdated() {
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

export function useCrmConfig() {
  const user = useAuthStore((s) => s.user);
  const [config, setConfig] = useState<CrmSetupConfig | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await crmService.getSetup();
      setConfig(data);
    } catch {
      // fall back silently to default Sales labels
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.activeWorkspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handler = () => void load();
    window.addEventListener(UPDATE_EVENT, handler);
    return () => window.removeEventListener(UPDATE_EVENT, handler);
  }, [load]);

  return {
    config,
    loading,
    terminology: config?.terminology ?? DEFAULT_TERMINOLOGY,
    services: config?.services ?? [],
    verticalType: config?.verticalType ?? "SALES",
    scopeLevel: config?.scopeLevel ?? "OWN",
    reload: load,
  };
}
