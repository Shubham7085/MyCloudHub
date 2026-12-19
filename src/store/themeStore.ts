import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Theme = 'dark' | 'light' | 'system';
/** UI style: 'classic' = original MyCloudHub look (default), 'soft' = soft-glass pastel look. */
export type UiStyle = 'classic' | 'soft';

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  uiStyle: UiStyle;
  setUiStyle: (uiStyle: UiStyle) => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: 'system',
      setTheme: (theme) => set({ theme }),
      uiStyle: 'classic',
      setUiStyle: (uiStyle) => set({ uiStyle }),
    }),
    {
      name: 'theme-storage',
    }
  )
);
