import { describe, it, expect } from 'vitest';
import type { ItemCotejo } from '@/types';
import {
  applySingleScanToCotejoFastIndex,
  buildCotejoFastIndex,
  matchCodeInCotejoFastIndex
} from '@/features/live-sheets/utils/cotejoFastIndex';

function makeItem(partial: Partial<ItemCotejo> & { id: string }): ItemCotejo {
  return {
    hojaId: 'hoja-1',
    codigoWr: '',
    casillero: '',
    consignatario: '',
    tracking: '',
    pesoKg: 0,
    posicionEstante: 'REC',
    notas: '',
    estado: 'PENDIENTE',
    vecesEscaneado: 0,
    orden: 1,
    creadoEn: '2026-01-01T00:00:00Z',
    actualizadoEn: '2026-01-01T00:00:00Z',
    ...partial
  };
}

describe('cotejoFastIndex (O(1) fast-path para hojas grandes)', () => {
  it('resuelve coincidencias con herencia de grupo en Col A, multi-WR y últimos 6 dígitos TIB', () => {
    const items: ItemCotejo[] = [
      makeItem({ id: '1', consignatario: 'REINA SOFIA', codigoWr: 'WR000523354', orden: 1 }),
      makeItem({ id: '2', consignatario: '', codigoWr: 'WR000523355-WR000523356', orden: 2 }),
      makeItem({ id: '3', consignatario: '', codigoWr: '', orden: 3 }), // rompe el grupo
      makeItem({ id: '4', consignatario: '', codigoWr: 'WR000599999', orden: 4 })
    ];

    const index = buildCotejoFastIndex(items);

    const direct = matchCodeInCotejoFastIndex(index, 'wr000523354');
    expect(direct.isMatch).toBe(true);
    expect(direct.clientName).toBe('REINA SOFIA');
    expect(direct.hasValidName).toBe(true);
    expect(direct.matchedManifestIndices).toEqual([0]);

    // Herencia de grupo + multi-WR + solo dígitos
    const inherited = matchCodeInCotejoFastIndex(index, '523356');
    expect(inherited.isMatch).toBe(true);
    expect(inherited.clientName).toBe('REINA SOFIA');
    expect(inherited.matchedManifestIndices).toEqual([1]);

    // Fila después de salto vacío no hereda grupo anterior
    const afterGap = matchCodeInCotejoFastIndex(index, 'WR000599999');
    expect(afterGap.isMatch).toBe(true);
    expect(afterGap.hasValidName).toBe(false);
    expect(afterGap.resolvedName).toBe('CLIENTE AMEX');

    // No encontrado
    const missing = matchCodeInCotejoFastIndex(index, 'WR000510627');
    expect(missing.isMatch).toBe(false);
    expect(missing.resolvedName).toBe('NO ASIGNADO');
  });

  it('actualiza incrementalmente el conteo de escaneos y detecta filas del manifiesto afectadas al agregar y borrar', () => {
    const items: ItemCotejo[] = [
      makeItem({ id: '1', consignatario: 'REINA SOFIA', codigoWr: 'WR000523354', orden: 1 }),
      makeItem({ id: '2', consignatario: 'OTRO', codigoWr: 'WR000523399', orden: 2 })
    ];

    const index = buildCotejoFastIndex(items);

    // 1er escaneo en fila 3 (índice 2) encuentra WR000523354
    const next1 = [...items, makeItem({ id: 'temp-3', tracking: 'WR000523354', orden: 3 })];
    const r1 = applySingleScanToCotejoFastIndex(index, '', 'WR000523354', next1);
    expect(r1.affectedManifestIndices).toEqual([0]);
    expect(r1.isManifestRowFound(0)).toBe(true);
    expect(r1.isManifestRowFound(1)).toBe(false);
    expect(index.sourceItems).toBe(next1);

    // 2do escaneo duplicado del mismo WR en fila 4 (índice 3)
    const next2 = [...next1, makeItem({ id: 'temp-4', tracking: '523354', orden: 4 })];
    const r2 = applySingleScanToCotejoFastIndex(index, '', '523354', next2);
    expect(r2.isManifestRowFound(0)).toBe(true);

    // Borrar el 2do escaneo: sigue encontrado porque aún existe el 1ro
    const next3 = next2.map((it, idx) => (idx === 3 ? { ...it, tracking: '' } : it));
    const r3 = applySingleScanToCotejoFastIndex(index, '523354', '', next3);
    expect(r3.affectedManifestIndices).toEqual([0]);
    expect(r3.isManifestRowFound(0)).toBe(true);

    // Borrar el 1er escaneo: ahora la fila 0 deja de estar encontrada
    const next4 = next3.map((it, idx) => (idx === 2 ? { ...it, tracking: '' } : it));
    const r4 = applySingleScanToCotejoFastIndex(index, 'WR000523354', '', next4);
    expect(r4.affectedManifestIndices).toEqual([0]);
    expect(r4.isManifestRowFound(0)).toBe(false);
  });

  it('NO auto-empareja códigos escaneados cuya fila no tiene codigoWr en Col B (regresión 512121 vs 522121)', () => {
    const items: ItemCotejo[] = [
      makeItem({ id: '1', consignatario: 'RUTH NOEMI', codigoWr: 'WR000522121', orden: 1 }),
      makeItem({
        id: '99',
        consignatario: '',
        codigoWr: '',
        casillero: '512121',
        tracking: 'WR000512121',
        estado: 'NO_LISTADO',
        notas: 'NO ASIGNADO',
        orden: 99
      })
    ];

    const index = buildCotejoFastIndex(items);

    const falseScanWr = matchCodeInCotejoFastIndex(index, 'WR000512121');
    expect(falseScanWr.isMatch).toBe(false);
    expect(falseScanWr.resolvedName).toBe('NO ASIGNADO');

    const falseScanDigits = matchCodeInCotejoFastIndex(index, '512121');
    expect(falseScanDigits.isMatch).toBe(false);
    expect(falseScanDigits.resolvedName).toBe('NO ASIGNADO');

    const realScan = matchCodeInCotejoFastIndex(index, '522121');
    expect(realScan.isMatch).toBe(true);
    expect(realScan.clientName).toBe('RUTH NOEMI');
  });
});
