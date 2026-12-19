import { create } from 'zustand';

export interface Drive {
  id: string;
  provider: 'google' | 'onedrive' | 'dropbox';
  provider_account_id: string;
  email: string;
  name: string;
  avatar_url?: string;
  used_space: number;
  total_space: number;
  status: 'healthy' | 'syncing' | 'error';
  last_sync: string;
}

export interface DriveHistoryEntry {
  id: string; provider: string; email: string; name: string; avatar_url?: string | null;
  used_space: number; total_space: number; file_count: number | null;
  connected_at: string | null; last_sync: string | null; disconnected_at: string | null;
}

interface DriveState {
  drives: Drive[];
  history: DriveHistoryEntry[];
  fetchHistory: () => Promise<void>;
  removeHistory: (id: string) => Promise<boolean>;
  isLoading: boolean;
  error: string | null;
  fetchDrives: () => Promise<void>;
  disconnectDrive: (id: string) => Promise<boolean>;
  reset: () => void;
  syncDrive: (id: string) => Promise<void>;
}

const cachedDrives = (): Drive[] => { try { return JSON.parse(localStorage.getItem('mch-drives-cache') || '[]'); } catch { return []; } };

export const useDriveStore = create<DriveState>((set) => ({
  drives: cachedDrives(),
  history: [],
  isLoading: cachedDrives().length === 0,
  error: null,
  
  fetchDrives: async () => {
    set({ isLoading: true, error: null });
    try {
      const res = await fetch('/api/drives', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        set({ drives: data.drives });
        try { localStorage.setItem('mch-drives-cache', JSON.stringify(data.drives)); } catch {}
      } else {
        const err = await res.json();
        set({ error: err.error || 'Failed to fetch drives' });
      }
    } catch (err) {
      set({ error: 'Network error while fetching drives' });
    } finally {
      set({ isLoading: false });
    }
  },

  disconnectDrive: async (id: string) => {
    try {
      const res = await fetch(`/api/drives/${id}`, { method: 'DELETE', credentials: 'include' });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        set(state => ({
          drives: state.drives.filter(d => d.id !== id),
          history: data.history ? [data.history, ...state.history] : state.history,
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to disconnect drive:', err);
      return false;
    }
  },

  fetchHistory: async () => {
    try {
      const res = await fetch('/api/drives/history', { credentials: 'include' });
      if (res.ok) { const data = await res.json(); set({ history: data.history || [] }); }
    } catch { /* history is optional */ }
  },

  removeHistory: async (id: string) => {
    try {
      const res = await fetch(`/api/drives/history/${id}`, { method: 'DELETE', credentials: 'include' });
      if (res.ok) { set(state => ({ history: state.history.filter(h => h.id !== id) })); return true; }
      return false;
    } catch { return false; }
  },

  reset: () => { try { localStorage.removeItem('mch-drives-cache'); localStorage.removeItem('mch-dashboard-cache'); } catch {} set({ drives: [], history: [], isLoading: true, error: null }); },

  syncDrive: async (id: string) => {
    // Optimistic status update
    set(state => ({
      drives: state.drives.map(d => d.id === id ? { ...d, status: 'syncing' } : d)
    }));

    try {
      const res = await fetch(`/api/drives/${id}/sync`, { method: 'POST', credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        set(state => ({
          drives: state.drives.map(d => d.id === id ? data.drive : d)
        }));
      } else {
        set(state => ({
          drives: state.drives.map(d => d.id === id ? { ...d, status: 'error' } : d)
        }));
      }
    } catch (err) {
      set(state => ({
        drives: state.drives.map(d => d.id === id ? { ...d, status: 'error' } : d)
      }));
    }
  }
}));
