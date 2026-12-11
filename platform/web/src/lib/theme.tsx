import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeId = 'cream' | 'moss';

const STORAGE_KEY = 'sf_theme_v1';

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (next: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'cream',
  setTheme: () => {},
});

function getInitialTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'moss' || stored === 'cream') return stored;
  } catch {
    // ignore storage failures
  }
  return document.documentElement.dataset.theme === 'moss' ? 'moss' : 'cream';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(getInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
