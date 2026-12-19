import { create } from 'zustand';
export interface AppNotification { id: string; title: string; body: string; at: number; read: boolean; kind: 'success'|'error'|'info'; }
const KEY = 'mch-notifications';
const load = (): AppNotification[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const save = (items: AppNotification[]) => { try { localStorage.setItem(KEY, JSON.stringify(items.slice(0, 50))); } catch {} };
interface State { items: AppNotification[]; add: (title: string, body: string, kind?: AppNotification['kind']) => void; markAllRead: () => void; clear: () => void; }
export const useNotificationStore = create<State>((set, get) => ({
  items: load(),
  add: (title, body, kind = 'info') => {
    const items = [{ id: `${Date.now()}-${Math.random().toString(36).slice(2,7)}`, title, body, at: Date.now(), read: false, kind }, ...get().items].slice(0, 50);
    save(items); set({ items });
  },
  markAllRead: () => { const items = get().items.map(i => ({ ...i, read: true })); save(items); set({ items }); },
  clear: () => { save([]); set({ items: [] }); },
}));
