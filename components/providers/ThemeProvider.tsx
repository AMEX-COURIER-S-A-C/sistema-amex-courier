'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  applyThemeToDocument,
  normalizeTheme,
  readStoredTheme,
  THEME_STORAGE_KEY,
  writeStoredTheme,
  type AmexThemeMode,
} from '@/lib/theme/themeStorage';

export type { AmexThemeMode };

interface ThemeContextValue {
  theme: AmexThemeMode;
  isDark: boolean;
  setTheme: (next: AmexThemeMode, options?: { animate?: boolean }) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface ViewTransitionLike {
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function readInitialClientTheme(): AmexThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'dark' || attr === 'light') return attr;
  }
  return readStoredTheme();
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Always initialize deterministically as 'light' for SSR hydration safety;
  // useIsoLayoutEffect immediately reconciles with the anti-FOUC boot script before paint.
  const [theme, setThemeState] = useState<AmexThemeMode>('light');
  const transitionInFlightRef = useRef(false);

  useIsoLayoutEffect(() => {
    const initial = readInitialClientTheme();
    applyThemeToDocument(initial);
    setThemeState((prev) => (prev === initial ? prev : initial));
  }, []);

  const commitTheme = useCallback((next: AmexThemeMode, animate: boolean) => {
    writeStoredTheme(next);

    if (typeof document === 'undefined') {
      setThemeState(next);
      return;
    }

    const doc = document as DocumentWithViewTransition;
    const root = doc.documentElement;
    const currentAttr = normalizeTheme(root.dataset.theme);

    if (currentAttr === next) {
      applyThemeToDocument(next, doc);
      setThemeState(next);
      return;
    }

    const canViewTransition =
      animate &&
      !prefersReducedMotion() &&
      typeof doc.startViewTransition === 'function' &&
      !transitionInFlightRef.current;

    if (!canViewTransition) {
      root.classList.add('amex-theme-switching');
      applyThemeToDocument(next, doc);
      setThemeState(next);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          root.classList.remove('amex-theme-switching');
        });
      });
      return;
    }

    transitionInFlightRef.current = true;
    root.classList.add('amex-theme-switching');

    let vt: ViewTransitionLike | undefined;
    try {
      vt = doc.startViewTransition!(() => {
        applyThemeToDocument(next, doc);
        setThemeState(next);
      });
    } catch {
      applyThemeToDocument(next, doc);
      setThemeState(next);
      root.classList.remove('amex-theme-switching');
      transitionInFlightRef.current = false;
      return;
    }

    const cleanup = () => {
      root.classList.remove('amex-theme-switching');
      transitionInFlightRef.current = false;
    };

    if (vt?.finished && typeof vt.finished.finally === 'function') {
      vt.finished.finally(cleanup);
    } else {
      window.setTimeout(cleanup, 360);
    }
  }, []);

  const setTheme = useCallback(
    (next: AmexThemeMode, options?: { animate?: boolean }) => {
      commitTheme(normalizeTheme(next), options?.animate ?? true);
    },
    [commitTheme]
  );

  const toggleTheme = useCallback(() => {
    const current =
      typeof document !== 'undefined'
        ? normalizeTheme(document.documentElement.dataset.theme)
        : theme;
    const next: AmexThemeMode = current === 'dark' ? 'light' : 'dark';
    commitTheme(next, true);
  }, [commitTheme, theme]);

  // Multi-tab real-time sync
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const synced = normalizeTheme(event.newValue);
      applyThemeToDocument(synced);
      setThemeState(synced);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Global keyboard shortcut: Ctrl+Shift+L / Cmd+Shift+L
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'l') return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable)
      ) {
        return;
      }

      event.preventDefault();
      toggleTheme();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
    }),
    [theme, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const FALLBACK_THEME_CONTEXT: ThemeContextValue = {
  theme: 'light',
  isDark: false,
  setTheme: () => {},
  toggleTheme: () => {},
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  return ctx ?? FALLBACK_THEME_CONTEXT;
}

export default ThemeProvider;
