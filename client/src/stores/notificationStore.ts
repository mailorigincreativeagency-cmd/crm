import { create } from "zustand";

interface NotificationStoreState {
  unreadCount: number;
  setUnreadCount: (count: number) => void;
  adjustUnread: (delta: number) => void;
  reset: () => void;
}

/**
 * Shared unread notification count so the Bell popover remains the single
 * poller while the sidebar badge and notifications page stay instantly in sync
 * with zero extra network requests.
 */
export const useNotificationStore = create<NotificationStoreState>((set) => ({
  unreadCount: 0,
  setUnreadCount: (count) =>
    set({ unreadCount: Math.max(0, Number.isFinite(count) ? count : 0) }),
  adjustUnread: (delta) =>
    set((state) => ({ unreadCount: Math.max(0, state.unreadCount + delta) })),
  reset: () => set({ unreadCount: 0 }),
}));
