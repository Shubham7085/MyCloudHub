import { create } from 'zustand';

export interface Prefs {
  timezone: string;
  language: string;
  defaultDriveId: string; // '' = most free space
  viewMode: 'grid' | 'list';
  trashAutoDeleteDays: number; // 0 = never
  notifications: boolean;
  aiEnabled: boolean; // default OFF — AI photo analysis opt-in
}

const KEY = 'mch-prefs';
const defaults: Prefs = {
  timezone: 'Asia/Kolkata',
  language: 'English (India)',
  defaultDriveId: '',
  viewMode: 'list',
  trashAutoDeleteDays: 0,
  notifications: false,
  aiEnabled: false,
};

function load(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return defaults;
  }
}

interface PrefsState extends Prefs {
  setPrefs: (p: Partial<Prefs>) => void;
  resetPrefs: () => void;
  applyServerPrefs: (p: Partial<Prefs> | null | undefined) => void;
}

const persist = (p: Prefs) => {
  const { timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications, aiEnabled } = p;
  try { localStorage.setItem(KEY, JSON.stringify({ timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications, aiEnabled })); } catch {}
};

export const usePrefsStore = create<PrefsState>((set) => ({
  ...load(),
  resetPrefs: () => { try { localStorage.removeItem(KEY); } catch {} set({ ...defaults }); },
  applyServerPrefs: (p) => {
    if (!p || typeof p !== 'object') return;
    const next: Prefs = { ...defaults, ...p };
    persist(next);
    set(next);
  },
  setPrefs: (p) => set((s) => {
    const next = { ...s, ...p };
    const { timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications, aiEnabled } = next;
    localStorage.setItem(KEY, JSON.stringify({ timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications, aiEnabled }));
    // Persist server-side too (best effort)
    fetch('/api/auth/profile', {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferences: { timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications, aiEnabled } }),
    }).catch(() => {});
    return next;
  }),
}));
