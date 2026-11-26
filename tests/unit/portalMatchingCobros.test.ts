import { describe, it, expect } from 'vitest';
import {
  cleanPortalText,
  createPortalCuentaIndex,
  isPortalSuperadminEmail,
  matchesExactConsignee,
  matchesGroupKeyword,
  normalizePortalMatchingRules,
  type PortalCuentaRule,
} from '@/features/cobros/services/portal-matching';

describe('Módulo 4.2: Motor de Matching de Cuentas del Portal', () => {
  it('normaliza texto limpiando espacios múltiples, mayúsculas y caracteres invisibles', () => {
    expect(cleanPortalText('  \u200Bamex   coqueticas\uFEFF  shop  ')).toBe('AMEX COQUETICAS SHOP');
    expect(isPortalSuperadminEmail('sistemaamexcourier@gmail.com')).toBe(true);
    expect(isPortalSuperadminEmail('GERENCIA@AMEXCOURIERPERU.COM')).toBe(true);
    expect(isPortalSuperadminEmail('coqueticasshop@gmail.com')).toBe(false);
  });

  it('filtra palabras bloqueadas y aplica fallback solo cuando no hay reglas explícitas', () => {
    const rules = normalizePortalMatchingRules({
      exactConsignees: ['AMEX', 'A', 'COQUETICAS SHOP', 'coqueticas   shop'],
      groupKeywords: ['AMEX', 'SAC', 'COURIER', 'AB', 'AURA', 'RUTA'],
      fallbackNombre: 'COQUETICAS',
      applyFallbackWhenEmpty: true,
    });

    expect(rules.exactConsignees).toEqual(['COQUETICAS SHOP']);
    expect(rules.groupKeywords).toEqual(['AURA', 'RUTA']);

    const fallbackOnly = normalizePortalMatchingRules({
      exactConsignees: [],
      groupKeywords: [],
      fallbackNombre: 'TABATA SUAREZ',
      applyFallbackWhenEmpty: true,
    });
    expect(fallbackOnly.exactConsignees).toEqual(['TABATA SUAREZ']);
  });

  it('valida coincidencia por palabra completa en siglas de grupo evitando falsos positivos', () => {
    expect(matchesExactConsignee('  coqueticas   shop ', 'COQUETICAS SHOP')).toBe(true);
    expect(matchesExactConsignee('COQUETICAS SHOP 2', 'COQUETICAS SHOP')).toBe(false);

    expect(matchesGroupKeyword('AMEX AURA JESSENIA', 'AURA')).toBe(true);
    expect(matchesGroupKeyword('AMEX LAURA PEREZ', 'AURA')).toBe(false);
    expect(matchesGroupKeyword('AMEX RUTA ERIKA', 'RUTA')).toBe(true);
    expect(matchesGroupKeyword('FRUTA EXPRESS', 'RUTA')).toBe(false);
    expect(matchesGroupKeyword('AMEX ÑANDU PERU', 'ÑANDU')).toBe(true);
  });

  it('resuelve cuentas por prioridad (exacto sobre grupo) y reporta conflictos deterministas', () => {
    const cuentas: PortalCuentaRule[] = [
      {
        id: 'c-coqueticas',
        nombreCuenta: 'COQUETICAS',
        email: 'coqueticasshop@gmail.com',
        exactConsignees: ['AMEX COQUETICAS', 'MARIA LOPEZ COQUETICAS', 'COQUETICAS SHOP'],
        groupKeywords: [],
      },
      {
        id: 'c-aura',
        nombreCuenta: 'AGENCIA AURA',
        email: 'aura@test.com',
        exactConsignees: [],
        groupKeywords: ['AURA'],
      },
      {
        id: 'c-aura-vip',
        nombreCuenta: 'AURA VIP CLIENTE',
        email: 'auravip@test.com',
        exactConsignees: ['AMEX AURA VIP MARIA'],
        groupKeywords: [],
      },
      {
        id: 'c-compartida-a',
        nombreCuenta: 'CUENTA ALFA',
        email: 'alfa@test.com',
        exactConsignees: ['AMEX COMPARTIDO'],
        groupKeywords: [],
      },
      {
        id: 'c-compartida-b',
        nombreCuenta: 'CUENTA BETA',
        email: 'beta@test.com',
        exactConsignees: ['AMEX COMPARTIDO'],
        groupKeywords: [],
      },
    ];

    const index = createPortalCuentaIndex(cuentas);

    expect(index.totalCuentas).toBe(5);
    expect(index.totalReglasExactas).toBe(6);
    expect(index.totalReglasGrupo).toBe(1);

    // Match exacto entre múltiples alias
    const m1 = index.resolve('  maria lopez   coqueticas ');
    expect(m1?.nombreCuenta).toBe('COQUETICAS');
    expect(m1?.matchType).toBe('exacto');

    // Match por sigla de grupo
    const m2 = index.resolve('AMEX AURA JESSENIA');
    expect(m2?.nombreCuenta).toBe('AGENCIA AURA');
    expect(m2?.matchType).toBe('grupo');
    expect(m2?.matchedRule).toBe('AURA');

    // Exacto gana sobre grupo
    const m3 = index.resolve('AMEX AURA VIP MARIA');
    expect(m3?.nombreCuenta).toBe('AURA VIP CLIENTE');
    expect(m3?.matchType).toBe('exacto');

    // Sin match para particular externo o placeholders
    expect(index.resolve('JUAN PEREZ PARTICULAR')).toBeNull();
    expect(index.resolve('SIN CLIENTE')).toBeNull();
    expect(index.resolve('')).toBeNull();

    // Conflicto entre 2 cuentas activas con el mismo alias exacto: desempate alfabético + conflictoCon
    const mConflict = index.resolve('AMEX COMPARTIDO');
    expect(mConflict?.nombreCuenta).toBe('CUENTA ALFA');
    expect(mConflict?.conflictoCon).toEqual(['CUENTA BETA']);
  });
});
