import { createStore } from 'zustand/vanilla';

export type SessionStatus =
  | 'idle'
  | 'connecting'
  | 'pairing'
  | 'connected'
  | 'logged-out'
  | 'error';

export interface SessionStateItem {
  id: string;
  name: string;
  phone: string;
  status: SessionStatus;
  pairingCode?: string;
  lastConnectedAt?: number;
  error?: string;
}

export interface SessionStoreState {
  sessions: Record<string, SessionStateItem>;

  // Actions
  setAllSessions: (items: SessionStateItem[]) => void;
  upsertSession: (item: SessionStateItem) => void;
  updateStatus: (
    id: string,
    status: SessionStatus,
    extra?: { pairingCode?: string; lastConnectedAt?: number; error?: string }
  ) => void;
  removeSession: (id: string) => void;
}

export const sessionStore = createStore<SessionStoreState>((set) => ({
  sessions: {},

  setAllSessions: (items) => {
    const next: Record<string, SessionStateItem> = {};
    for (const item of items) {
      next[item.id] = { ...item };
    }
    set({ sessions: next });
  },

  upsertSession: (item) => {
    set((state) => ({
      sessions: {
        ...state.sessions,
        [item.id]: { ...item },
      },
    }));
  },

  updateStatus: (id, status, extra) => {
    set((state) => {
      const existing = state.sessions[id];
      if (!existing) return state;

      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...existing,
            status,
            pairingCode:
              status === 'pairing'
                ? (extra?.pairingCode ?? existing.pairingCode)
                : undefined,
            lastConnectedAt: extra?.lastConnectedAt ?? existing.lastConnectedAt,
            error: status === 'error' ? (extra?.error ?? existing.error) : undefined,
          },
        },
      };
    });
  },

  removeSession: (id) => {
    set((state) => {
      const next = { ...state.sessions };
      delete next[id];
      return { sessions: next };
    });
  },
}));
