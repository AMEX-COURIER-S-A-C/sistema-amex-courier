export type AmexThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'amex_theme_v1';
export const LIGHT_THEME_COLOR = '#eeeae1';
export const DARK_THEME_COLOR = '#181b21';

export function normalizeTheme(value: unknown): AmexThemeMode {
  return value === 'dark' ? 'dark' : 'light';
}

export function readStoredTheme(storage?: Pick<Storage, 'getItem'> | null): AmexThemeMode {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return 'light';
    return normalizeTheme(store.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function writeStoredTheme(
  theme: AmexThemeMode,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

export function applyThemeToDocument(theme: AmexThemeMode, doc?: Document | null): void {
  const targetDoc = doc !== undefined ? doc : typeof document !== 'undefined' ? document : null;
  if (!targetDoc) return;

  const root = targetDoc.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;

  const themeColor = theme === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  const meta = targetDoc.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', themeColor);
  }
}

/**
 * Script síncrono anti-FOUC ejecutado en <head> antes del primer renderizado.
 * Inicia siempre en claro en dispositivos nuevos y aplica el último tema guardado en 0ms.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var t=localStorage.getItem(k)==='dark'?'dark':'light';var r=document.documentElement;r.dataset.theme=t;r.style.colorScheme=t;var c=t==='dark'?'${DARK_THEME_COLOR}':'${LIGHT_THEME_COLOR}';var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute('content',c);}else{var e=document.createElement('meta');e.name='theme-color';e.content=c;document.head.appendChild(e);}}catch(err){document.documentElement.dataset.theme='light';document.documentElement.style.colorScheme='light';}})();`;
