import { useEffect, ReactNode } from 'react';
import { useThemeStore } from '../store/themeStore';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { theme, uiStyle } = useThemeStore();

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
      root.classList.add(systemTheme);
      return;
    }

    root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('ui-classic', 'ui-soft');
    root.classList.add(uiStyle === 'soft' ? 'ui-soft' : 'ui-classic');
    root.dataset.uiStyle = uiStyle;
  }, [uiStyle]);

  return <>{children}</>;
}
