import { create } from 'zustand';
import { usePrefsStore } from './prefsStore';
import { useDriveStore } from './driveStore';
import { useNotificationStore } from './notificationStore';
import { useUploadStore } from './uploadStore';

// Nothing from the previous account may leak into the next session on a
// shared browser: drives, notifications, upload tasks + saved resumable
// sessions, and preferences are all reset on logout / account change.
function resetSessionStores() {
  useDriveStore.getState().reset();
  useNotificationStore.getState().clear();
  useUploadStore.getState().resetUploads();
  usePrefsStore.getState().resetPrefs();
  try { localStorage.removeItem('mch-recent-searches'); localStorage.removeItem('mch-dashboard-cache'); } catch { /* ignore */ }
}
function loadPrefsFor(user: User | null) {
  if (user?.preferences) usePrefsStore.getState().applyServerPrefs(user.preferences);
  else usePrefsStore.getState().resetPrefs();
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  username?: string;
  timezone?: string;
  language?: string;
  preferences?: any;
  role?: 'owner' | 'viewer';
  viewerOf?: { name: string; email: string }[];
}

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  setLoading: (isLoading: boolean) => void;
  checkAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

/** True when the signed-in account has the read-only viewer role. */
export const useIsViewer = () => useAuthStore(s => s.user?.role === 'viewer');

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  setUser: (user) => {
    const prev = get().user;
    if (!user) {
      resetSessionStores();
    } else if (!prev || prev.id !== user.id) {
      // Fresh login (or account switch): clear the previous session, then
      // load this user's saved preferences.
      resetSessionStores();
      loadPrefsFor(user);
    }
    set({ user, isAuthenticated: !!user });
  },
  setLoading: (isLoading) => set({ isLoading }),
  
  checkAuth: async () => {
    try {
      // DEV DEMO MODE BYPASS
      if (import.meta.env.DEV && localStorage.getItem('dev_demo_user')) {
        const demoUser = JSON.parse(localStorage.getItem('dev_demo_user')!);
        set({ user: demoUser, isAuthenticated: true });
        return;
      }

      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const prev = get().user;
        if (prev && prev.id !== data.user?.id) resetSessionStores();
        set({ user: data.user, isAuthenticated: true });
        if (data.user?.preferences) usePrefsStore.getState().applyServerPrefs(data.user.preferences);
      } else {
        // Only a definitive auth rejection clears the previous session;
        // a transient server/network error must not wipe local data.
        if (res.status === 401 || res.status === 403) resetSessionStores();
        set({ user: null, isAuthenticated: false });
      }
    } catch (err) {
      set({ user: null, isAuthenticated: false });
    } finally {
      set({ isLoading: false });
    }
  },
  
  logout: async () => {
    try {
      if (import.meta.env.DEV) {
        localStorage.removeItem('dev_demo_user');
      }
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      resetSessionStores();
      set({ user: null, isAuthenticated: false });
    }
  }
}));
