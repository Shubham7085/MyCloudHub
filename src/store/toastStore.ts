import { create } from 'zustand';

export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error'; }
interface DialogState {
  kind: 'confirm' | 'prompt';
  title: string;
  body?: string;
  placeholder?: string;
  confirmLabel?: string;
  resolve: (v: any) => void;
}
interface ToastState {
  toasts: Toast[];
  dialog: DialogState | null;
  toast: (text: string, kind?: Toast['kind']) => void;
  dismiss: (id: number) => void;
  confirmDialog: (title: string, body?: string, confirmLabel?: string) => Promise<boolean>;
  promptDialog: (title: string, placeholder?: string) => Promise<string | null>;
  closeDialog: (value: any) => void;
}

let seq = 1;
export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  dialog: null,
  toast: (text, kind = 'info') => {
    const id = seq++;
    set(s => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    setTimeout(() => get().dismiss(id), 4200);
  },
  dismiss: (id) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  confirmDialog: (title, body, confirmLabel = 'Confirm') =>
    new Promise<boolean>((resolve) => {
      // Never leave a replaced dialog's promise hanging forever.
      const prev = get().dialog;
      if (prev) prev.resolve(prev.kind === 'confirm' ? false : null);
      set({ dialog: { kind: 'confirm', title, body, confirmLabel, resolve } });
    }),
  promptDialog: (title, placeholder) =>
    new Promise<string | null>((resolve) => {
      const prev = get().dialog;
      if (prev) prev.resolve(prev.kind === 'confirm' ? false : null);
      set({ dialog: { kind: 'prompt', title, placeholder, confirmLabel: 'Create', resolve } });
    }),
  closeDialog: (value) => {
    const d = get().dialog;
    set({ dialog: null });
    d?.resolve(value);
  },
}));

export const toast = (text: string, kind?: Toast['kind']) => useToastStore.getState().toast(text, kind);
export const confirmDialog = (title: string, body?: string, confirmLabel?: string) =>
  useToastStore.getState().confirmDialog(title, body, confirmLabel);
export const promptDialog = (title: string, placeholder?: string) =>
  useToastStore.getState().promptDialog(title, placeholder);
