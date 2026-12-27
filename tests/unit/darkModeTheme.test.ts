import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  applyThemeToDocument,
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  normalizeTheme,
  readStoredTheme,
  THEME_BOOT_SCRIPT,
  THEME_STORAGE_KEY,
  writeStoredTheme,
} from '@/lib/theme/themeStorage';
import { getLoginThemeTokens } from '@/lib/themes/seasonalConfig';

const ROOT = process.cwd();

describe('themeStorage (Apple Graphite Pro Dark Mode)', () => {
  it('inicia siempre en light por defecto y normaliza valores inválidos', () => {
    expect(normalizeTheme(undefined)).toBe('light');
    expect(normalizeTheme('sepia')).toBe('light');
    expect(normalizeTheme('dark')).toBe('dark');
    expect(readStoredTheme(null)).toBe('light');
  });

  it('persiste y lee el tema elegido en storage de forma segura', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    expect(readStoredTheme(storage)).toBe('light');
    writeStoredTheme('dark', storage);
    expect(map.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(readStoredTheme(storage)).toBe('dark');

    writeStoredTheme('light', storage);
    expect(readStoredTheme(storage)).toBe('light');
  });

  it('tolera errores de acceso a localStorage (modo privado)', () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredTheme(throwingStorage)).toBe('light');
    expect(() => writeStoredTheme('dark', throwingStorage)).not.toThrow();
  });

  it('actualiza dataset.theme, colorScheme y meta theme-color en el documento', () => {
    const setAttribute = vi.fn();
    const fakeDoc = {
      documentElement: {
        dataset: {} as Record<string, string>,
        style: { colorScheme: '' },
      },
      querySelector: vi.fn((sel: string) =>
        sel === 'meta[name="theme-color"]' ? { setAttribute } : null
      ),
    } as unknown as Document;

    applyThemeToDocument('dark', fakeDoc);
    expect(fakeDoc.documentElement.dataset.theme).toBe('dark');
    expect(fakeDoc.documentElement.style.colorScheme).toBe('dark');
    expect(setAttribute).toHaveBeenCalledWith('content', DARK_THEME_COLOR);

    applyThemeToDocument('light', fakeDoc);
    expect(fakeDoc.documentElement.dataset.theme).toBe('light');
    expect(fakeDoc.documentElement.style.colorScheme).toBe('light');
    expect(setAttribute).toHaveBeenCalledWith('content', LIGHT_THEME_COLOR);
  });

  it('el boot script anti-FOUC referencia la llave y colores correctos', () => {
    expect(THEME_BOOT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_BOOT_SCRIPT).toContain(DARK_THEME_COLOR);
    expect(THEME_BOOT_SCRIPT).toContain(LIGHT_THEME_COLOR);
  });
});

describe('seasonalConfig dark mode sync', () => {
  it('devuelve paleta Apple Graphite Pro para login/cortinas cuando colorMode es dark', () => {
    const dark = getLoginThemeTokens('default', 'dark');
    expect(dark.isChristmas).toBe(false);
    expect(dark.pageBackground).toBe('#0f1115');
    expect(dark.cardBackground).toBe('#181b21');
    expect(dark.submitBtnBackground).toBe('#0a84ff');

    const light = getLoginThemeTokens('default', 'light');
    expect(light.pageBackground).toBe('#e6e2d8');
    expect(light.cardBackground).toBe('#f7f4ee');
    expect(light.submitBtnBackground).toBe('#244b85');
  });
});

describe('Integridad de cableado del Modo Oscuro y Modo Claro Marfil', () => {
  it('layout.tsx incluye boot script anti-FOUC, ThemeProvider y hojas de modo claro/oscuro', () => {
    const layout = fs.readFileSync(path.join(ROOT, 'app', 'layout.tsx'), 'utf8');
    expect(layout).toContain('THEME_BOOT_SCRIPT');
    expect(layout).toContain('suppressHydrationWarning');
    expect(layout).toContain('ThemeProvider');
    expect(layout).toContain('./light-mode-comfort.css');
    expect(layout).toContain('./dark-mode.css');
    expect(layout).toContain('./dark-mode-sheets.css');
    expect(layout).toContain('./dark-mode-documentary.css');

    const lightComfort = fs.readFileSync(path.join(ROOT, 'app', 'light-mode-comfort.css'), 'utf8');
    const lightComfortNoComments = lightComfort.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(lightComfortNoComments).toContain('@media screen');
    expect(lightComfortNoComments).not.toContain('@media print');
    expect(lightComfort).toContain('html[data-theme="light"]');
    expect(lightComfort).toContain('.rotulos-a4-sheet');
    expect(lightComfort).toContain('.gsheet-table');
    expect(lightComfort).toContain('#ffffff');
  });

  it('HeaderBar posiciona AppleThemeSwitch inmediatamente antes del dropdown de usuario', () => {
    const header = fs.readFileSync(path.join(ROOT, 'components', 'HeaderBar.tsx'), 'utf8');
    const switchIdx = header.indexOf('<AppleThemeSwitch');
    const userIdx = header.indexOf('header-user-dropdown');
    expect(switchIdx).toBeGreaterThan(-1);
    expect(userIdx).toBeGreaterThan(switchIdx);
    expect(header).toContain("tone={isDark ? 'on-dark' : 'on-light'}");
  });

  it('UniverAmexSheet mantiene celdas blancas nítidas con darkMode desactivado y barra superior oscura', () => {
    const univer = fs.readFileSync(
      path.join(ROOT, 'features', 'live-sheets', 'components', 'UniverAmexSheet.tsx'),
      'utf8'
    );
    expect(univer).toContain('darkMode: false');
    expect(univer).toContain('univerAPI.toggleDarkMode(false)');

    const sheetsDark = fs.readFileSync(
      path.join(ROOT, 'app', 'dark-mode-sheets.css'),
      'utf8'
    );
    expect(sheetsDark).toContain('.gsheet-header-minimal');
    expect(sheetsDark).toContain('.gsheet-hm-back');
    expect(sheetsDark).toContain('.gsheet-hm-btn');
    expect(sheetsDark).toContain('.gsheet-hm-kpi');
    expect(sheetsDark).toContain('background: #ffffff !important;');
  });

  it('las hojas físicas A4/térmicas conservan WYSIWYG blanco y no se oscurecen', () => {
    for (const rel of [
      'features/formato-entrega/components/ActaDocumentPreview.tsx',
      'features/invoices/components/InvoiceDocumentPreview.tsx',
      'features/rotulos/components/RotulosSheetPreview.tsx',
      'components/modals/ThermalLabelModal.tsx',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content).not.toContain('--amex-canvas');
      expect(content).not.toContain('--amex-surface');
    }

    const docDark = fs.readFileSync(
      path.join(ROOT, 'app', 'dark-mode-documentary.css'),
      'utf8'
    );
    const docDarkNoComments = docDark.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(docDarkNoComments).toContain('@media screen');
    expect(docDarkNoComments).not.toContain('@media print');
    expect(docDark).toContain('.rotulos-a4-sheet');
    expect(docDark).toContain('.acta-a4-sheet');
    expect(docDark).toContain('.invoice-paper');
    expect(docDark).toContain('color-scheme: light !important');
  });

  it('tokens.css define Apple Graphite Pro y View Transitions API con reduced-motion', () => {
    const tokens = fs.readFileSync(path.join(ROOT, 'app', 'tokens.css'), 'utf8');
    expect(tokens).toContain('html[data-theme="dark"]');
    expect(tokens).toContain('#0f1115');
    expect(tokens).toContain('#181b21');
    expect(tokens).toContain('#0a84ff');
    expect(tokens).toContain('::view-transition-old(root)');
    expect(tokens).toContain('::view-transition-new(root)');
    expect(tokens).toContain('prefers-reduced-motion: reduce');
  });

  it('InventoryTable y PhysicalInventoryPdfButton usan variables --amex-* sin fondos claros hardcodeados', () => {
    const table = fs.readFileSync(
      path.join(ROOT, 'features', 'inventory', 'components', 'InventoryTable.tsx'),
      'utf8'
    );
    expect(table).not.toContain("let rowBg = '#ffffff'");
    expect(table).not.toContain('bg-[#fafbfc]');
    expect(table).not.toContain('text-[#0f172a]');
    expect(table).toContain('var(--amex-surface, #ffffff)');

    const pdfBtn = fs.readFileSync(
      path.join(ROOT, 'features', 'inventory', 'components', 'PhysicalInventoryPdfButton.tsx'),
      'utf8'
    );
    expect(pdfBtn).not.toContain("background: '#fff1f2'");
    expect(pdfBtn).toContain('var(--amex-danger-bg, #fff1f2)');

    const despacho = fs.readFileSync(
      path.join(ROOT, 'features', 'despacho-rutas', 'components', 'DespachoRutasTab.tsx'),
      'utf8'
    );
    expect(despacho).not.toMatch(/\.despacho-metric-card\s*\{\s*background:\s*#ffffff;/);
    expect(despacho).not.toMatch(/\.despacho-ruta-card\s*\{\s*background:\s*#ffffff;/);
    expect(despacho).not.toMatch(/\.despacho-header-title[\s\S]{0,120}color:\s*#0f172a;/);

    const builder = fs.readFileSync(
      path.join(ROOT, 'features', 'despacho-rutas', 'components', 'RutaBuilderModal.tsx'),
      'utf8'
    );
    expect(builder).not.toMatch(/\.ruta-builder-dialog\s*\{\s*background:\s*#ffffff;/);

    const invJobs = fs.readFileSync(
      path.join(ROOT, 'features', 'inventory-jobs', 'components', 'InventarioJobsTab.tsx'),
      'utf8'
    );
    expect(invJobs).not.toContain("bgLight: '#f0fdf4'");
    expect(invJobs).not.toContain("bgLight: '#eff6ff'");
    expect(invJobs).not.toContain("bgLight: '#fffbeb'");
    expect(invJobs).not.toContain('${f.color}40');

    const syncTib = fs.readFileSync(
      path.join(ROOT, 'features', 'inventory', 'modals', 'SyncTibModal.tsx'),
      'utf8'
    );
    expect(syncTib).not.toContain("iconBg: '#dcfce7'");
    expect(syncTib).not.toContain("iconBg: '#dbeafe'");
    expect(syncTib).not.toContain("iconBg: '#fef3c7'");
  });
});
