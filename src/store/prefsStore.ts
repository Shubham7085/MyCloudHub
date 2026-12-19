import { create } from 'zustand';

export interface Prefs {
  timezone: string;
  language: string;
  defaultDriveId: string; // '' = most free space
  viewMode: 'grid' | 'list';
  trashAutoDeleteDays: number; // 0 = never
  notifications: boolean;
}

const KEY = 'mch-prefs';
const defaults: Prefs = {
  timezone: 'Asia/Kolkata',
  language: 'English (India)',
  defaultDriveId: '',
  viewMode: 'list',
  trashAutoDeleteDays: 0,
  notifications: false,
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
}

export const usePrefsStore = create<PrefsState>((set) => ({
  ...load(),
  setPrefs: (p) => set((s) => {
    const next = { ...s, ...p };
    const { timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications } = next;
    localStorage.setItem(KEY, JSON.stringify({ timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications }));
    // Persist server-side too (best effort)
    fetch('/api/auth/profile', {
      method: 'PATCH', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferences: { timezone, language, defaultDriveId, viewMode, trashAutoDeleteDays, notifications } }),
    }).catch(() => {});
    return next;
  }),
}));
