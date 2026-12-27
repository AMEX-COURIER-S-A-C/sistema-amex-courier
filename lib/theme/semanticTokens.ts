import type { CSSProperties } from 'react';

/**
 * Fuente única de verdad de tokens semánticos AMEX (Light / Apple Graphite Pro Dark)
 * para estilos inline, configuraciones JS/TS y componentes dinámicos.
 *
 * Nunca uses hexes pastel fijos (#f0fdf4, #eff6ff, #fffbeb, #fee2e2, etc.) en JS/TSX.
 * Consume AMEX_TOKENS o AMEX_STATUS_TONES para que cualquier módulo se adapte
 * automáticamente entre modo claro y oscuro.
 */

export type AmexStatusTone =
  | 'brand'
  | 'ok'
  | 'amber'
  | 'danger'
  | 'info'
  | 'purple'
  | 'neutral';

export const AMEX_TOKENS = {
  // Superficies (Marfil / Sepia Suave "Reader Comfort")
  canvas: 'var(--amex-canvas, #e6e2d8)',
  surface: 'var(--amex-surface, #f7f4ee)',
  surfaceSubtle: 'var(--amex-surface-subtle, #ece8df)',
  surfaceHover: 'var(--amex-surface-hover, #e3ded3)',
  surfaceElevated: 'var(--amex-surface-elevated, #f7f4ee)',
  surfaceHeader: 'var(--amex-surface-header, #eeeae1)',

  // Bordes
  border: 'var(--amex-border, #d5cfc2)',
  borderStrong: 'var(--amex-border-strong, #c2bba9)',
  borderSubtle: 'var(--amex-border-subtle, #e1dcd0)',

  // Tinta / Tipografía
  ink: 'var(--amex-ink, #221f1a)',
  inkSecondary: 'var(--amex-ink-secondary, #4b453c)',
  inkMuted: 'var(--amex-ink-muted, #696156)',
  inkFaint: 'var(--amex-ink-faint, #8c8376)',

  // Marca
  brand: 'var(--amex-brand, #244b85)',
  brandHover: 'var(--amex-brand-hover, #1c3c6b)',
  brandSubtle: 'var(--amex-brand-subtle, #e2e8f0)',
  brandBorder: 'var(--amex-brand-border, #b8c7dc)',

  // Estados semánticos
  ok: 'var(--amex-ok, #276749)',
  okBg: 'var(--amex-ok-bg, #e4efe6)',
  okBorder: 'var(--amex-ok-border, #b8d4be)',

  amber: 'var(--amex-amber, #975a16)',
  amberBg: 'var(--amex-amber-bg, #f3e9d2)',
  amberBorder: 'var(--amex-amber-border, #e0cb9e)',

  danger: 'var(--amex-danger, #9b2c2c)',
  dangerBg: 'var(--amex-danger-bg, #f4e1dd)',
  dangerBorder: 'var(--amex-danger-border, #dfb5ad)',

  info: 'var(--amex-info, #2b5b84)',
  infoBg: 'var(--amex-info-bg, #e2eaf0)',
  infoBorder: 'var(--amex-info-border, #b6cbd9)',

  purple: 'var(--amex-purple, #6b4685)',
  purpleBg: 'var(--amex-purple-bg, #ede7f1)',
  purpleBorder: 'var(--amex-purple-border, #cfc1d9)',

  neutralBg: 'var(--amex-neutral-bg, #eae5db)',
  neutralBorder: 'var(--amex-neutral-border, #d5cfc2)',

  // Papel físico WYSIWYG (invariable entre temas)
  paperBg: 'var(--amex-paper-bg, #ffffff)',
  paperInk: 'var(--amex-paper-ink, #0f172a)',
  paperBorder: 'var(--amex-paper-border, #d7dde8)',
} as const;

export interface AmexTonePalette {
  fg: string;
  bg: string;
  border: string;
  shadowRgba: string;
}

export const AMEX_STATUS_TONES: Record<AmexStatusTone, AmexTonePalette> = {
  brand: {
    fg: AMEX_TOKENS.brand,
    bg: AMEX_TOKENS.brandSubtle,
    border: AMEX_TOKENS.brandBorder,
    shadowRgba: 'rgba(37, 99, 235, 0.25)',
  },
  ok: {
    fg: AMEX_TOKENS.ok,
    bg: AMEX_TOKENS.okBg,
    border: AMEX_TOKENS.okBorder,
    shadowRgba: 'rgba(22, 163, 74, 0.25)',
  },
  amber: {
    fg: AMEX_TOKENS.amber,
    bg: AMEX_TOKENS.amberBg,
    border: AMEX_TOKENS.amberBorder,
    shadowRgba: 'rgba(217, 119, 6, 0.25)',
  },
  danger: {
    fg: AMEX_TOKENS.danger,
    bg: AMEX_TOKENS.dangerBg,
    border: AMEX_TOKENS.dangerBorder,
    shadowRgba: 'rgba(220, 38, 38, 0.25)',
  },
  info: {
    fg: AMEX_TOKENS.info,
    bg: AMEX_TOKENS.infoBg,
    border: AMEX_TOKENS.infoBorder,
    shadowRgba: 'rgba(2, 132, 199, 0.25)',
  },
  purple: {
    fg: AMEX_TOKENS.purple,
    bg: AMEX_TOKENS.purpleBg,
    border: AMEX_TOKENS.purpleBorder,
    shadowRgba: 'rgba(124, 58, 237, 0.25)',
  },
  neutral: {
    fg: AMEX_TOKENS.inkSecondary,
    bg: AMEX_TOKENS.neutralBg,
    border: AMEX_TOKENS.neutralBorder,
    shadowRgba: 'rgba(15, 23, 42, 0.12)',
  },
};

export function getStatusToneStyle(tone: AmexStatusTone): CSSProperties {
  const palette = AMEX_STATUS_TONES[tone];
  return {
    color: palette.fg,
    background: palette.bg,
    borderColor: palette.border,
  };
}
