import { expect, test } from '@playwright/test';
import {
  COBROS_SUBMODULES,
  MANIFIESTOS_TIB_SUBMODULES,
  SCANNER_SUBMODULES,
  SYSTEM_MODULES,
} from '../../lib/navigation/registry';

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';

const MODULE_PATHS = Array.from(
  new Set([
    ...SYSTEM_MODULES.map((m) => m.path),
    ...COBROS_SUBMODULES.map((s) => s.path),
    ...SCANNER_SUBMODULES.map((s) => s.path),
    ...MANIFIESTOS_TIB_SUBMODULES.map((s) => s.path),
  ])
);

/**
 * Auditoría integral de modo oscuro (Apple Graphite Pro) en los 19 módulos y submódulos.
 *
 * Detecta automáticamente:
 * 1) Contenedores grandes con fondo claro inesperado (luminancia > 0.72) en modo oscuro.
 * 2) Textos visibles con contraste crítico (ratio < 2.2) sobre su fondo efectivo.
 *
 * Respeta explícitamente:
 * - Papel físico WYSIWYG (.amex-paper-wysiwyg, .rotulos-a4-sheet, .acta-a4-sheet, .invoice-paper, .dni-a4-sheet, .shipping-label-card)
 * - Celdas blancas intencionales de Amex Excel (canvas UniverJS, .gsheet-table, .msheet-table)
 *
 * Uso:
 *   E2E_EMAIL=... E2E_PASSWORD=... npx playwright test tests/e2e/dark-mode-audit.auth.spec.ts
 */
test('audita los 19 módulos en modo oscuro sin fondos blancos inesperados ni contraste roto', async ({
  page,
}) => {
  test.skip(
    !email || !password,
    'Define E2E_EMAIL y E2E_PASSWORD (y opcionalmente PLAYWRIGHT_BASE_URL) para ejecutar la auditoría autenticada en modo oscuro.'
  );
  test.setTimeout(180_000);

  await page.goto(`${baseUrl}/login`);
  await page.getByPlaceholder('sistemaamexcourier@gmail.com').fill(email!);
  await page.getByPlaceholder('••••••••').fill(password!);
  await page.getByRole('button', { name: 'Ingresar al Sistema' }).click();
  await page.waitForURL(/\/dashboard(?:\/|$)/, { timeout: 30_000 });

  // Activa modo oscuro persistido antes de recorrer los módulos
  await page.evaluate(() => {
    localStorage.setItem('amex_theme_v1', 'dark');
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  });

  const findings: Array<{ path: string; whiteSurfaces: string[]; lowContrast: string[] }> = [];

  for (const routePath of MODULE_PATHS) {
    await page.goto(`${baseUrl}${routePath}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);

    // Asegura modo oscuro activo tras navegación
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });

    const audit = await page.evaluate(() => {
      const WYSIWYG_EXCLUDE =
        '.amex-paper-wysiwyg, .rotulos-a4-sheet, .rotulo-strip-preview, .acta-a4-sheet, .invoice-paper, .dni-a4-sheet, .shipping-label-card, .gsheet-table, .msheet-table, .gsheet-viewport, .msheet-grid-scroll, .template-mock-cell, [data-univer-container]';

      const parseRgb = (value: string): [number, number, number, number] | null => {
        const m = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
      };

      const luminance = ([r, g, b]: [number, number, number]) => {
        const s = [r, g, b].map((c) => {
          const n = c / 255;
          return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
      };

      const contrastRatio = (l1: number, l2: number) =>
        (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

      const getEffectiveBg = (el: Element): [number, number, number] => {
        let cur: Element | null = el;
        while (cur) {
          const rgba = parseRgb(getComputedStyle(cur).backgroundColor);
          if (rgba && rgba[3] >= 0.85) return [rgba[0], rgba[1], rgba[2]];
          cur = cur.parentElement;
        }
        return [15, 17, 21]; // --amex-canvas oscuro
      };

      const whiteSurfaces: string[] = [];
      const lowContrast: string[] = [];

      const main = document.querySelector('.main-content') || document.body;
      const nodes = main.querySelectorAll('*');

      for (const el of nodes) {
        if (el.closest(WYSIWYG_EXCLUDE)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 16) continue;

        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
          continue;
        }

        // 1. Superficies grandes inesperadamente blancas en modo oscuro
        const bg = parseRgb(style.backgroundColor);
        if (bg && bg[3] >= 0.85 && rect.width >= 90 && rect.height >= 36) {
          const lum = luminance([bg[0], bg[1], bg[2]]);
          if (lum > 0.72) {
            const label = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} (${Math.round(rect.width)}x${Math.round(rect.height)}, ${style.backgroundColor})`;
            if (whiteSurfaces.length < 8) whiteSurfaces.push(label);
          }
        }

        // 2. Textos directos con contraste crítico sobre fondo efectivo
        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length >= 2
        );
        if (hasDirectText) {
          const fg = parseRgb(style.color);
          if (fg && fg[3] >= 0.5) {
            const effBg = getEffectiveBg(el);
            const ratio = contrastRatio(luminance([fg[0], fg[1], fg[2]]), luminance(effBg));
            if (ratio < 2.2) {
              const snippet = (el.textContent || '').trim().slice(0, 32);
              if (lowContrast.length < 8) {
                lowContrast.push(`"${snippet}" ratio=${ratio.toFixed(2)} fg=${style.color} bg=rgb(${effBg.join(',')})`);
              }
            }
          }
        }
      }

      return { whiteSurfaces, lowContrast };
    });

    if (audit.whiteSurfaces.length > 0 || audit.lowContrast.length > 0) {
      findings.push({ path: routePath, ...audit });
    }
  }

  expect(
    findings,
    `Hallazgos de modo oscuro detectados:\n${JSON.stringify(findings, null, 2)}`
  ).toEqual([]);
});
