import apiClient from "@/api/client";

export interface EventInvitee {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

export interface UserEvent {
  id: string;
  itemType: "event";
  workspaceId: string;
  createdById: string;
  creatorName: string;
  creatorAvatar: string | null;
  isCreator: boolean;
  title: string;
  description: string | null;
  eventDate: string; // YYYY-MM-DD
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  reminderMinutes: number | null;
  reminderAtUtc: string | null;
  eventStartUtc: string | null;
  inviteeIds: string[];
  invitees: EventInvitee[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveUserEventPayload {
  title: string;
  description?: string | null;
  eventDate: string;
  isAllDay: boolean;
  startTime?: string | null;
  endTime?: string | null;
  reminderMinutes: number | null;
  inviteeIds: string[];
}

export const EVENT_REMINDER_OPTIONS: { value: string; label: string }[] = [
  { value: "none", label: "No reminder" },
  { value: "15", label: "15 min before" },
  { value: "30", label: "30 min before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

export const QUICK_TIME_PRESETS: {
  label: string;
  start: string;
  end: string;
}[] = [
  { label: "09:00–10:00", start: "09:00", end: "10:00" },
  { label: "11:00–12:00", start: "11:00", end: "12:00" },
  { label: "14:00–15:00", start: "14:00", end: "15:00" },
  { label: "16:00–17:00", start: "16:00", end: "17:00" },
];

export function formatEventDateDDMMYYYY(isoDate?: string | null): string {
  if (!isoDate) return "";
  const clean = String(isoDate).split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatEventTimeSummary(ev: {
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
}): string {
  if (ev.isAllDay) return "All day";
  if (ev.startTime && ev.endTime) return `${ev.startTime}–${ev.endTime}`;
  return ev.startTime || "Scheduled";
}

export const userEventsService = {
  async list(params?: { search?: string; from?: string; to?: string }) {
    const qs = new URLSearchParams();
    if (params?.search) qs.append("search", params.search);
    if (params?.from) qs.append("from", params.from);
    if (params?.to) qs.append("to", params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await apiClient.get(`/events${suffix}`);
    return (res.data?.data || []) as UserEvent[];
  },

  async getById(id: string) {
    const res = await apiClient.get(`/events/${id}`);
    return res.data?.data as UserEvent;
  },

  async create(payload: SaveUserEventPayload) {
    const res = await apiClient.post("/events", payload);
    return res.data as {
      success: boolean;
      data: UserEvent;
      warning?: string;
      warnings?: string[];
    };
  },

  async update(id: string, payload: Partial<SaveUserEventPayload>) {
    const res = await apiClient.put(`/events/${id}`, payload);
    return res.data as {
      success: boolean;
      data: UserEvent;
      warning?: string;
      warnings?: string[];
    };
  },

  async move(id: string, eventDate: string) {
    const res = await apiClient.patch(`/events/${id}/move`, { eventDate });
    return res.data as {
      success: boolean;
      data: UserEvent;
      warning?: string;
      warnings?: string[];
    };
  },

  async remove(id: string) {
    const res = await apiClient.delete(`/events/${id}`);
    return res.data as { success: boolean };
  },
};
