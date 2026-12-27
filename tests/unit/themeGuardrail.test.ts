import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AMEX_STATUS_TONES, AMEX_TOKENS, getStatusToneStyle } from '@/lib/theme/semanticTokens';

const ROOT = process.cwd();
const SCAN_ROOTS = ['app', 'components', 'features'];

/**
 * Lista blanca explícita y documentada:
 * - Vistas previas de papel físico WYSIWYG (A4 / térmico / boletas / actas / facturas / DNI)
 * - Exportaciones PDF / DOCX / Excel / Canvas PNG
 * - Identidad de marca / logos / arte estacional de login
 * - Motor canvas externo UniverJS (celdas blancas intencionales)
 * - Rutas API / manifest
 */
const EXCLUDED_PATH_RE =
  /(?:^|[\\/])(?:api|__tests__)(?:[\\/]|$)|rotulos|actas|invoices|dni|boletas|login|univer|pdf|docx|excel|export|template|clipboardTableImage|santa|SistemaAmexLogo|ThermalLabelModal|app[\\/]manifest\.ts/i;

function collectSourceFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(tsx|ts)$/.test(entry.name) && !EXCLUDED_PATH_RE.test(fullPath)) {
        files.push(fullPath);
      }
    }
  };
  for (const root of SCAN_ROOTS) walk(path.join(ROOT, root));
  return files;
}

function rel(filePath: string): string {
  return path.relative(ROOT, filePath).replaceAll('\\', '/');
}

describe('Theme Guardrail — Blindaje contra colores hardcodeados', () => {
  const files = collectSourceFiles();

  it('expone tokens semánticos completos y utilidades Tailwind v4 @theme inline', () => {
    expect(AMEX_TOKENS.canvas).toContain('var(--amex-canvas');
    expect(AMEX_TOKENS.surface).toContain('var(--amex-surface');
    expect(AMEX_TOKENS.ink).toContain('var(--amex-ink');
    expect(Object.keys(AMEX_STATUS_TONES).sort()).toEqual([
      'amber',
      'brand',
      'danger',
      'info',
      'neutral',
      'ok',
      'purple',
    ]);
    expect(getStatusToneStyle('ok')).toEqual({
      color: AMEX_TOKENS.ok,
      background: AMEX_TOKENS.okBg,
      borderColor: AMEX_TOKENS.okBorder,
    });

    const globals = fs.readFileSync(path.join(ROOT, 'app', 'globals.css'), 'utf8');
    expect(globals).toContain('@theme inline');
    expect(globals).toContain('--color-amex-surface: var(--amex-surface);');
    expect(globals).toContain('--color-amex-ink: var(--amex-ink);');

    const darkCss = fs.readFileSync(path.join(ROOT, 'app', 'dark-mode.css'), 'utf8');
    expect(darkCss).toContain('.bg-blue-50');
    expect(darkCss).toContain('.bg-emerald-50');
    expect(darkCss).toContain('.bg-amber-100');
    expect(darkCss).toContain('.bg-red-50');
    expect(darkCss).toContain('.bg-purple-100');
  });

  it('prohíbe clases Tailwind con hexes arbitrarios (bg-[#...], text-[#...], border-[#...])', () => {
    const violations: string[] = [];
    const re = /\b(?:bg|text|border|from|to|via)-\[#[0-9a-fA-F]{3,8}\]/g;
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const matches = line.match(re);
        if (matches) violations.push(`${rel(file)}:${idx + 1} -> ${matches.join(', ')}`);
      });
    }
    expect(violations).toEqual([]);
  });

  it('prohíbe propiedades JS de color/fondo pastel hardcodeadas (bgLight, borderLight, iconBg, bgSoft, ACCENT_SOFT)', () => {
    const violations: string[] = [];
    const re = /\b(?:bgLight|borderLight|iconBg|bgSoft|ACCENT_SOFT|cardBg|panelBg|headerBg|pillBg|rowBg)\s*[:=]\s*['"]#(?:[0-9a-fA-F]{3,8})['"]/;
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (re.test(line)) violations.push(`${rel(file)}:${idx + 1} -> ${line.trim()}`);
      });
    }
    expect(violations).toEqual([]);
  });

  it('prohíbe mutaciones directas de hover DOM con hexes fijos (currentTarget.style.* = "#...")', () => {
    const violations: string[] = [];
    const re = /currentTarget\.style\.(?:background|backgroundColor|color|borderColor)\s*=\s*['"]#[0-9a-fA-F]{3,8}['"]/;
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (re.test(line)) violations.push(`${rel(file)}:${idx + 1} -> ${line.trim()}`);
      });
    }
    expect(violations).toEqual([]);
  });

  it('prohíbe bloques <style>{...}</style> inline con fondos claros o tinta oscura sin var(--amex-*)', () => {
    const violations: string[] = [];
    const styleBlockRe = /<style[^>]*>\{`([\s\S]*?)`\}<\/style>/g;
    const rawRuleRe =
      /(?:background(?:-color)?\s*:\s*(?:#fff(?:fff)?|#f8fafc|#f1f5f9|#f9fafb|#eff6ff|#f0fdf4|#fffbeb|#dcfce7|#fee2e2|#fecaca)\b|(?<!-)color\s*:\s*(?:#0f172a|#1e293b|#334155|#111827|#000(?:000)?)\b)/i;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      while ((match = styleBlockRe.exec(content)) !== null) {
        const css = match[1];
        for (const line of css.split(/\r?\n/)) {
          if (line.includes('var(--amex-')) continue;
          if (rawRuleRe.test(line)) {
            violations.push(`${rel(file)} -> ${line.trim()}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('prohíbe stroke/fill SVG claros fijos fuera de var(--amex-*) en gráficos de interfaz', () => {
    const violations: string[] = [];
    const re = /\bstroke=["']#(?:edf0f5|e2e6ed|e2e8f0|cbd2df|cbd5e1|f1f5f9|f8fafc|fff(?:fff)?)["']/i;
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (re.test(line)) violations.push(`${rel(file)}:${idx + 1} -> ${line.trim()}`);
      });
    }
    expect(violations).toEqual([]);
  });
});
