import { useEffect, ReactNode } from 'react';
import { useThemeStore } from '../store/themeStore';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { theme } = useThemeStore();

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark', 'ui-soft', 'ui-classic');
    delete root.dataset.uiStyle;

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
      root.classList.add(systemTheme);
      return;
    }

    root.classList.add(theme);
  }, [theme]);


  return <>{children}</>;
}
