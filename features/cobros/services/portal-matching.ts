export const PORTAL_SUPERADMIN_EMAILS: readonly string[] = [
  'sistemaamexcourier@gmail.com',
  'gerencia@amexcourierperu.com',
];

export const BLOCKED_PORTAL_GROUP_KEYWORDS = new Set([
  'AMEX',
  'COURIER',
  'PERU',
  'MIAMI',
  'LIMA',
  'SAC',
  'S.A.C',
  'EIRL',
  'SRL',
]);

export interface PortalCuentaRule {
  id: string;
  nombreCuenta: string;
  email: string;
  exactConsignees: string[];
  groupKeywords: string[];
}

export interface PortalCuentaMatch {
  cuentaId: string;
  nombreCuenta: string;
  email: string;
  matchType: 'exacto' | 'grupo';
  matchedRule: string;
  conflictoCon?: string[];
}

export interface PortalCuentaIndex {
  cuentas: PortalCuentaRule[];
  totalCuentas: number;
  totalReglasExactas: number;
  totalReglasGrupo: number;
  resolve: (consignatarioTib: string | null | undefined) => PortalCuentaMatch | null;
}

export function cleanPortalText(value: unknown): string {
  return String(value || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function isPortalSuperadminEmail(email?: string | null): boolean {
  if (!email || typeof email !== 'string') return false;
  return PORTAL_SUPERADMIN_EMAILS.includes(email.trim().toLowerCase());
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseRawTerms(raw: unknown): string[] {
  const out: string[] = [];
  const pushClean = (val: unknown) => {
    const clean = cleanPortalText(val);
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
  };

  if (Array.isArray(raw)) {
    for (const item of raw) pushClean(item);
  } else if (typeof raw === 'string') {
    for (const part of raw.split(',')) pushClean(part);
  }
  return out;
}

/**
 * Normaliza reglas de matching del Portal con paridad exacta respecto a
 * portal-clientes-amex/lib/portal/matching.ts.
 */
export function normalizePortalMatchingRules(options: {
  exactConsignees?: unknown;
  groupKeywords?: unknown;
  fallbackNombre?: string | null;
  applyFallbackWhenEmpty?: boolean;
}): { exactConsignees: string[]; groupKeywords: string[] } {
  const {
    exactConsignees: rawExact,
    groupKeywords: rawGroup,
    fallbackNombre,
    applyFallbackWhenEmpty = false,
  } = options;

  const exactConsignees = parseRawTerms(rawExact).filter(
    (term) => term.length >= 2 && term !== 'AMEX'
  );

  const groupKeywords = parseRawTerms(rawGroup).filter(
    (term) => term.length >= 3 && !BLOCKED_PORTAL_GROUP_KEYWORDS.has(term)
  );

  if (applyFallbackWhenEmpty && exactConsignees.length === 0 && groupKeywords.length === 0) {
    const cleanNombre = cleanPortalText(fallbackNombre);
    if (cleanNombre && cleanNombre.length >= 2 && cleanNombre !== 'AMEX') {
      exactConsignees.push(cleanNombre);
    }
  }

  return { exactConsignees, groupKeywords };
}

export function matchesExactConsignee(consigneeName: unknown, exactRule: unknown): boolean {
  const cleanConsignee = cleanPortalText(consigneeName);
  const cleanRule = cleanPortalText(exactRule);
  if (!cleanConsignee || !cleanRule || cleanRule.length < 2 || cleanRule === 'AMEX') {
    return false;
  }
  return cleanConsignee === cleanRule;
}

function buildGroupKeywordRegex(cleanRule: string): RegExp | null {
  if (!cleanRule || cleanRule.length < 3 || BLOCKED_PORTAL_GROUP_KEYWORDS.has(cleanRule)) {
    return null;
  }
  const tokens = cleanRule.split(' ').filter(Boolean).map(escapeRegex);
  if (tokens.length === 0) return null;
  const body = tokens.join('\\s+');
  return new RegExp(`(?:^|[^A-Z0-9ÁÉÍÓÚÜÑ])${body}(?:$|[^A-Z0-9ÁÉÍÓÚÜÑ])`, 'i');
}

/**
 * Coincidencia por palabra completa (con soporte para Ñ y vocales acentuadas).
 * Ej.: 'AURA' coincide con 'AMEX AURA JESSENIA', pero jamás con 'AMEX LAURA PEREZ'.
 */
export function matchesGroupKeyword(consigneeName: unknown, groupRule: unknown): boolean {
  const cleanConsignee = cleanPortalText(consigneeName);
  const cleanRule = cleanPortalText(groupRule);
  if (!cleanConsignee) return false;
  const regex = buildGroupKeywordRegex(cleanRule);
  if (!regex) return false;
  return regex.test(cleanConsignee);
}

/**
 * Construye un índice en memoria para resolver consignatarios TIB hacia su Cuenta Titular del Portal
 * en tiempo O(1) para alias exactos y con regex precompiladas para siglas de agencia.
 *
 * Precedencia:
 * 1. Coincidencia exacta (alias_palabras_clave)
 * 2. Coincidencia por sigla de grupo (palabras_clave_grupo)
 * Si varias cuentas activas coinciden en el mismo nivel, se desempata por regla más larga
 * y luego orden alfabético, registrando `conflictoCon` para advertencia visual.
 */
export function createPortalCuentaIndex(cuentasInput: PortalCuentaRule[] = []): PortalCuentaIndex {
  const exactMap = new Map<string, Array<{ cuenta: PortalCuentaRule; rule: string }>>();
  const compiledGroups: Array<{ cuenta: PortalCuentaRule; rule: string; regex: RegExp }> = [];
  const normalizedCuentas: PortalCuentaRule[] = [];

  let totalReglasExactas = 0;
  let totalReglasGrupo = 0;

  for (const rawCuenta of cuentasInput) {
    const nombreCuenta = cleanPortalText(rawCuenta.nombreCuenta);
    if (!nombreCuenta) continue;

    const { exactConsignees, groupKeywords } = normalizePortalMatchingRules({
      exactConsignees: rawCuenta.exactConsignees,
      groupKeywords: rawCuenta.groupKeywords,
      fallbackNombre: nombreCuenta,
      applyFallbackWhenEmpty: true,
    });

    const cuenta: PortalCuentaRule = {
      id: String(rawCuenta.id || nombreCuenta),
      nombreCuenta,
      email: String(rawCuenta.email || '').trim().toLowerCase(),
      exactConsignees,
      groupKeywords,
    };

    normalizedCuentas.push(cuenta);
    totalReglasExactas += exactConsignees.length;
    totalReglasGrupo += groupKeywords.length;

    for (const exactRule of exactConsignees) {
      const list = exactMap.get(exactRule) || [];
      if (!list.some((item) => item.cuenta.id === cuenta.id)) {
        list.push({ cuenta, rule: exactRule });
        exactMap.set(exactRule, list);
      }
    }

    for (const groupRule of groupKeywords) {
      const regex = buildGroupKeywordRegex(groupRule);
      if (regex) {
        compiledGroups.push({ cuenta, rule: groupRule, regex });
      }
    }
  }

  const pickWinner = (
    hits: Array<{ cuenta: PortalCuentaRule; rule: string }>,
    matchType: 'exacto' | 'grupo'
  ): PortalCuentaMatch => {
    const bestByAccount = new Map<string, { cuenta: PortalCuentaRule; rule: string }>();
    for (const hit of hits) {
      const prev = bestByAccount.get(hit.cuenta.id);
      if (!prev || hit.rule.length > prev.rule.length) {
        bestByAccount.set(hit.cuenta.id, hit);
      }
    }

    const sorted = Array.from(bestByAccount.values()).sort(
      (a, b) =>
        b.rule.length - a.rule.length ||
        a.cuenta.nombreCuenta.localeCompare(b.cuenta.nombreCuenta, 'es')
    );

    const winner = sorted[0];
    const others = Array.from(
      new Set(
        sorted
          .slice(1)
          .map((item) => item.cuenta.nombreCuenta)
          .filter((name) => name !== winner.cuenta.nombreCuenta)
      )
    );

    return {
      cuentaId: winner.cuenta.id,
      nombreCuenta: winner.cuenta.nombreCuenta,
      email: winner.cuenta.email,
      matchType,
      matchedRule: winner.rule,
      ...(others.length > 0 ? { conflictoCon: others } : {}),
    };
  };

  const resolve = (consignatarioTib: string | null | undefined): PortalCuentaMatch | null => {
    const clean = cleanPortalText(consignatarioTib);
    if (!clean || clean === 'SIN NOMBRE' || clean === 'SIN CLIENTE') {
      return null;
    }

    const exactHits = exactMap.get(clean);
    if (exactHits && exactHits.length > 0) {
      return pickWinner(exactHits, 'exacto');
    }

    if (compiledGroups.length > 0) {
      const groupHits: Array<{ cuenta: PortalCuentaRule; rule: string }> = [];
      for (const entry of compiledGroups) {
        if (entry.regex.test(clean)) {
          groupHits.push({ cuenta: entry.cuenta, rule: entry.rule });
        }
      }
      if (groupHits.length > 0) {
        return pickWinner(groupHits, 'grupo');
      }
    }

    return null;
  };

  return {
    cuentas: normalizedCuentas,
    totalCuentas: normalizedCuentas.length,
    totalReglasExactas,
    totalReglasGrupo,
    resolve,
  };
}
