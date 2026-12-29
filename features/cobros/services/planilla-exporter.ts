import writeXlsxFile, { type SheetData, type Row } from 'write-excel-file/browser';
import { parseMoneyOrZero, roundMoney } from '@/lib/utils/money';
import type { FilaResultadoCobro } from '@/app/api/cobros/cruzar-planilla/route';
import type { PortalCuentaMatch } from './portal-matching';
import {
  buildRecurringHomogeneousGroupClientKeySet,
  buildSimpleClientKeySet,
  classifyMultiWrGroup,
  cleanTrackingValue,
  deduplicateBillingRowsByWr,
  detectDuplicateWrs,
  formatDuplicateWrNote,
  formatWrNormalizationNote,
  getRowNormalizedWrs,
  isGroupedWrRow,
  makeWrOccurrenceKey,
  normalizeClientNameKey,
  normalizeInstructivoWrToken,
  resolveEffectiveBillingClientKey,
  type DeduplicateBillingResult,
  type DuplicateWrReport,
  type MultiWrGroupClassification,
  type WrNormalizationReason,
} from './wr-matching';

interface NormalizationAuditEntry {
  filaOriginal: number | string;
  original: string;
  normalizado: string;
  motivo: WrNormalizationReason;
  cliente: string;
  ubicacion: string;
  encontrado: boolean;
}

function appendNormalizationAuditSection(
  dataCruce: SheetData,
  auditRows: NormalizationAuditEntry[],
  totalNormRows: number
): void {
  if (auditRows.length === 0) return;

  const ordenadas = [...auditRows].sort((a, b) => {
    const fa = typeof a.filaOriginal === 'number' ? a.filaOriginal : Number.MAX_SAFE_INTEGER;
    const fb = typeof b.filaOriginal === 'number' ? b.filaOriginal : Number.MAX_SAFE_INTEGER;
    if (fa !== fb) return fa - fb;
    return a.normalizado.localeCompare(b.normalizado);
  });

  dataCruce.push([]);
  dataCruce.push([]);
  dataCruce.push([]);

  dataCruce.push([
    {
      value: `AVISO DE WRS NORMALIZADOS DESDE EL INSTRUCTIVO (${ordenadas.length} CÓDIGOS EN ${totalNormRows} FILAS)`,
      columnSpan: 6,
      fontWeight: 'bold' as const,
      fontSize: 10.5,
      textColor: '#0C4A6E',
      backgroundColor: '#BAE6FD',
      align: 'left' as const,
      alignVertical: 'center' as const,
      height: 22,
      borderColor: '#0284C7',
      borderStyle: 'thin' as const,
      topBorderStyle: 'medium' as const,
      leftBorderStyle: 'medium' as const,
      rightBorderStyle: 'medium' as const,
    },
    null,
    null,
    null,
    null,
    null,
  ]);

  const auditHeaderStyle = {
    fontWeight: 'bold' as const,
    fontSize: 9.5,
    backgroundColor: '#0284C7',
    textColor: '#FFFFFF',
    align: 'center' as const,
    alignVertical: 'center' as const,
    borderColor: '#0369A1',
    borderStyle: 'thin' as const,
    height: 20,
  };

  dataCruce.push([
    { ...auditHeaderStyle, value: 'FILA INSTRUCTIVO', type: String, leftBorderStyle: 'medium' as const },
    { ...auditHeaderStyle, value: 'VALOR ORIGINAL', type: String },
    { ...auditHeaderStyle, value: 'WR NORMALIZADO', type: String },
    { ...auditHeaderStyle, value: 'CLIENTE TIB', type: String },
    { ...auditHeaderStyle, value: 'UBICACIÓN EN CRUCE', type: String },
    { ...auditHeaderStyle, value: 'MOTIVO / ESTADO', type: String, rightBorderStyle: 'medium' as const },
  ]);

  for (let i = 0; i < ordenadas.length; i++) {
    const row = ordenadas[i];
    const isLast = i === ordenadas.length - 1;
    const bg = i % 2 === 0 ? '#F0F9FF' : '#FFFFFF';
    const motivoLabel = row.motivo === 'sin-prefijo' ? 'Sin prefijo "WR"' : 'Ceros completados';
    const estadoLabel = row.encontrado ? '✓ Encontrado en TIB' : '⚠ No encontrado';

    const cellBase = {
      backgroundColor: bg,
      borderColor: '#0284C7',
      borderStyle: 'thin' as const,
      ...(isLast ? { bottomBorderStyle: 'medium' as const } : {}),
      alignVertical: 'center' as const,
      height: 19,
    };

    dataCruce.push([
      {
        ...cellBase,
        value: row.filaOriginal,
        type: typeof row.filaOriginal === 'number' ? Number : String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
        leftBorderStyle: 'medium' as const,
      },
      {
        ...cellBase,
        value: row.original,
        type: String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
        textColor: '#B45309',
      },
      {
        ...cellBase,
        value: row.normalizado,
        type: String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
        textColor: '#0369A1',
      },
      {
        ...cellBase,
        value: row.cliente,
        type: String,
      },
      {
        ...cellBase,
        value: row.ubicacion,
        type: String,
        align: 'center' as const,
      },
      {
        ...cellBase,
        value: `${motivoLabel} · ${estadoLabel}`,
        type: String,
        textColor: row.encontrado ? '#0369A1' : '#991B1B',
        rightBorderStyle: 'medium' as const,
      },
    ]);
  }
}

function appendDuplicateAuditSection(
  dataCruce: SheetData,
  duplicateReport: DuplicateWrReport,
  billingDedup: DeduplicateBillingResult
): void {
  if (duplicateReport.grupos.length === 0) return;

  dataCruce.push([]);
  dataCruce.push([]);
  dataCruce.push([]);

  dataCruce.push([
    {
      value: `AVISO DE WRS REPETIDOS EN EL INSTRUCTIVO (${duplicateReport.totalWrsUnicosRepetidos} ${duplicateReport.totalWrsUnicosRepetidos === 1 ? 'CÓDIGO' : 'CÓDIGOS'} · ${duplicateReport.totalOcurrenciasExtra} ${duplicateReport.totalOcurrenciasExtra === 1 ? 'REPETICIÓN EXTRA' : 'REPETICIONES EXTRAS'})`,
      columnSpan: 6,
      fontWeight: 'bold' as const,
      fontSize: 10.5,
      textColor: '#581C87',
      backgroundColor: '#E9D5FF',
      align: 'left' as const,
      alignVertical: 'center' as const,
      height: 22,
      borderColor: '#7C3AED',
      borderStyle: 'thin' as const,
      topBorderStyle: 'medium' as const,
      leftBorderStyle: 'medium' as const,
      rightBorderStyle: 'medium' as const,
    },
    null,
    null,
    null,
    null,
    null,
  ]);

  const headerStyle = {
    fontWeight: 'bold' as const,
    fontSize: 9.5,
    backgroundColor: '#7C3AED',
    textColor: '#FFFFFF',
    align: 'center' as const,
    alignVertical: 'center' as const,
    borderColor: '#6D28D9',
    borderStyle: 'thin' as const,
    height: 20,
  };

  dataCruce.push([
    { ...headerStyle, value: 'WR NORMALIZADO', type: String, leftBorderStyle: 'medium' as const },
    { ...headerStyle, value: 'REPETICIONES', type: String },
    { ...headerStyle, value: 'FILAS INSTRUCTIVO', type: String },
    { ...headerStyle, value: 'CLIENTE(S) TIB', type: String },
    { ...headerStyle, value: 'TIPO DE REPETICIÓN', type: String },
    { ...headerStyle, value: 'ACCIÓN EN COBRO', type: String, rightBorderStyle: 'medium' as const },
  ]);

  for (let i = 0; i < duplicateReport.grupos.length; i++) {
    const g = duplicateReport.grupos[i];
    const isLast = i === duplicateReport.grupos.length - 1;
    const bg = i % 2 === 0 ? '#FAF5FF' : '#FFFFFF';

    const clientesUnicos = Array.from(new Set(g.ocurrencias.map((o) => o.cliente).filter(Boolean)));
    const tieneSimple = g.ocurrencias.some((o) => !o.esMultiWr);
    const tieneMulti = g.ocurrencias.some((o) => o.esMultiWr);

    let tipoLabel = 'Entre filas';
    if (g.soloIntraCelda) {
      tipoLabel = 'Intra-celda (misma fila)';
    } else if (tieneSimple && tieneMulti) {
      tipoLabel = g.tieneRepetidoIntraCelda ? 'Simple + Multi-WR (e intra-celda)' : 'Simple + Multi-WR';
    } else if (tieneMulti) {
      tipoLabel = g.tieneRepetidoIntraCelda ? 'Multi-WR (e intra-celda)' : 'Entre Multi-WR';
    }

    const keptFilas = g.ocurrencias
      .filter((o) => billingDedup.keptOccurrenceKeys.has(makeWrOccurrenceKey(o.filaOriginal, o.detalleIndex)))
      .map((o) => o.filaOriginal);
    const omittedFilas = g.ocurrencias
      .filter((o) => billingDedup.omittedOccurrenceKeys.has(makeWrOccurrenceKey(o.filaOriginal, o.detalleIndex)))
      .map((o) => o.filaOriginal);

    const accionParts: string[] = [];
    if (keptFilas.length > 0) {
      accionParts.push(`Pasa fila ${keptFilas[0]}`);
    } else {
      accionParts.push('Ninguna elegible para Cobro');
    }
    if (omittedFilas.length > 0) {
      const uniqOmitted = Array.from(new Set(omittedFilas));
      accionParts.push(
        `Omitida${omittedFilas.length > 1 ? 's' : ''}: ${omittedFilas.length} (fila${uniqOmitted.length > 1 ? 's' : ''} ${uniqOmitted.join(', ')})`
      );
    }

    const cellBase = {
      backgroundColor: bg,
      borderColor: '#7C3AED',
      borderStyle: 'thin' as const,
      ...(isLast ? { bottomBorderStyle: 'medium' as const } : {}),
      alignVertical: 'center' as const,
      height: 19,
    };

    dataCruce.push([
      {
        ...cellBase,
        value: g.wr,
        type: String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
        textColor: '#6B21A8',
        leftBorderStyle: 'medium' as const,
      },
      {
        ...cellBase,
        value: `${g.totalOcurrencias}x`,
        type: String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
        textColor: '#7E22CE',
      },
      {
        ...cellBase,
        value: g.filasOriginales.join(', '),
        type: String,
        align: 'center' as const,
        fontWeight: 'bold' as const,
      },
      {
        ...cellBase,
        value: clientesUnicos.join(' / ') || 'SIN NOMBRE',
        type: String,
        wrap: true,
      },
      {
        ...cellBase,
        value: tipoLabel,
        type: String,
        align: 'center' as const,
      },
      {
        ...cellBase,
        value: accionParts.join(' · '),
        type: String,
        textColor: '#581C87',
        fontWeight: 'bold' as const,
        wrap: true,
        rightBorderStyle: 'medium' as const,
      },
    ]);
  }
}

export type { FilaResultadoCobro };

export interface OpcionesExportarPlanilla {
  getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
  fechaReferencia?: string;
  /** Resolvedor de Cuenta Titular del Portal a partir del consignatario oficial TIB */
  resolveCuentaPortal?: (consignatarioTib: string) => PortalCuentaMatch | null;
  /** Cuando es true (por defecto si se pasa resolveCuentaPortal), agrupa por Cuenta Portal */
  agruparPorCuentaPortal?: boolean;
}

/**
 * Extrae la fecha del nombre del archivo instructivo o toma la fecha actual
 */
export function obtenerInfoFecha(fechaRef?: string) {
  const mesesAbrev: Record<string, number> = {
    ENE: 0, FEB: 1, MAR: 2, ABR: 3, MAY: 4, JUN: 5,
    JUL: 6, AGO: 7, SET: 8, SEP: 8, OCT: 9, NOV: 10, DIC: 11
  };
  const diasSemana = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

  let fecha = new Date();
  if (fechaRef) {
    const m1 = fechaRef.match(/(\d{1,2})\s*(SET|SEP|OCT|NOV|DIC|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO)/i);
    if (m1) {
      const d = parseInt(m1[1], 10);
      const m = mesesAbrev[m1[2].toUpperCase().slice(0, 3)];
      const y = fecha.getFullYear();
      fecha = new Date(y, m, d);
    } else {
      const m2 = fechaRef.match(/\b(\d{1,2})[-.](\d{1,2})\b/);
      if (m2) {
        const d = parseInt(m2[1], 10);
        const m = parseInt(m2[2], 10);
        if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
          const y = fecha.getFullYear();
          const candidate = new Date(y, m - 1, d);
          if (candidate.getMonth() === m - 1 && candidate.getDate() === d) {
            fecha = candidate;
          }
        }
      }
    }
  }

  const diaNombre = diasSemana[fecha.getDay()] || 'HOY';
  const diaStr = String(fecha.getDate()).padStart(2, '0');
  const mesStr = String(fecha.getMonth() + 1).padStart(2, '0');
  const anioStr = String(fecha.getFullYear());

  // Título sin la terminación KMMQ
  const tituloCobros = `COBROS REALIZADOS DEL DIA ${diaNombre} ${diaStr}-${mesStr}-${anioStr}`;
  const nombreHojaCobro = `COBRO ${diaStr}.${mesStr}`;

  return { fecha, diaNombre, diaStr, mesStr, anioStr, tituloCobros, nombreHojaCobro };
}

const ACCOUNTING_USD_FORMAT = '_("$ "* #,##0.00_);_("$ "* (#,##0.00);_("$ "* "-"??_);_(@_)';

/**
 * Construye la 3ra hoja ("COBRO CONSOLIDADO"):
 * - Incluye los WRs simples + filas promovidas de grupos Multi-WR.
 * - Agrupa todos los paquetes de cada cuenta/cliente en UN SOLO bloque continuo,
 *   respetando el orden de primera aparición de cada cliente en el instructivo y el orden interno de sus filas.
 * - Tabla continua desde la columna A: NOMBRE | CONSIGNATARIO TIB | PESO | PRECIO $ | wr | tracking.
 * - Combina verticalmente (rowSpan) únicamente la celda NOMBRE sobre todo el bloque del cliente.
 * - CONSIGNATARIO TIB muestra siempre el nombre literal oficial de TIB en cada fila sin combinar.
 * - Columna PRECIO $ vacía para llenado manual, con fila TOTAL al final usando fórmula =SUM(D2:D...).
 */
export function buildCobroConsolidadoSheetData(filasSimples: FilaResultadoCobro[]): SheetData {
  const ordenadasBase = [...filasSimples].sort(
    (a, b) => (a.filaOriginal ?? Number.MAX_SAFE_INTEGER) - (b.filaOriginal ?? Number.MAX_SAFE_INTEGER)
  );

  // Agrupar manteniendo el orden de primera aparición en el instructivo para que ninguna cuenta quede partida
  const bloquesPorCliente = new Map<string, FilaResultadoCobro[]>();
  for (const fila of ordenadasBase) {
    const key = normalizeClientNameKey(fila.cliente) || 'SIN NOMBRE';
    const list = bloquesPorCliente.get(key);
    if (list) {
      list.push(fila);
    } else {
      bloquesPorCliente.set(key, [fila]);
    }
  }
  const ordenadasPorInstructivo: FilaResultadoCobro[] = [];
  for (const list of bloquesPorCliente.values()) {
    ordenadasPorInstructivo.push(...list);
  }

  const thinBlackBorder = {
    borderColor: '#000000',
    borderStyle: 'thin' as const,
  };

  const headerStyle = {
    fontWeight: 'bold' as const,
    backgroundColor: '#4472C4',
    textColor: '#ffffff',
    align: 'center' as const,
    alignVertical: 'center' as const,
    height: 22,
    ...thinBlackBorder,
  };

  const greenCellBase = {
    backgroundColor: '#E2EFDA',
    align: 'center' as const,
    alignVertical: 'center' as const,
    ...thinBlackBorder,
  };

  const consigneeCellBase = {
    backgroundColor: '#F2F6FC',
    align: 'left' as const,
    alignVertical: 'center' as const,
    ...thinBlackBorder,
  };

  const blueCellBase = {
    backgroundColor: '#D9E1F2',
    alignVertical: 'center' as const,
    ...thinBlackBorder,
  };

  const precioCellBase = {
    align: 'right' as const,
    alignVertical: 'center' as const,
    format: ACCOUNTING_USD_FORMAT,
    ...thinBlackBorder,
  };

  const sheetData: SheetData = [
    [
      { value: 'NOMBRE', ...headerStyle },
      { value: 'CONSIGNATARIO', ...headerStyle },
      { value: 'PESO', ...headerStyle },
      { value: 'PRECIO $', ...headerStyle },
      { value: 'wr', ...headerStyle },
      { value: 'tracking', ...headerStyle },
    ],
  ];

  if (ordenadasPorInstructivo.length === 0) {
    return sheetData;
  }

  let idx = 0;
  while (idx < ordenadasPorInstructivo.length) {
    const clienteActual = normalizeClientNameKey(ordenadasPorInstructivo[idx].cliente) || 'SIN NOMBRE';
    let runEnd = idx + 1;
    while (
      runEnd < ordenadasPorInstructivo.length &&
      (normalizeClientNameKey(ordenadasPorInstructivo[runEnd].cliente) || 'SIN NOMBRE') === clienteActual
    ) {
      runEnd++;
    }
    const runLength = runEnd - idx;

    for (let j = idx; j < runEnd; j++) {
      const it = ordenadasPorInstructivo[j];
      const pesoNum = typeof it.pesoTotal === 'number' && it.pesoTotal > 0
        ? it.pesoTotal
        : (parseFloat(String(it.pesoFormateado || '0').replace(',', '.')) || 0);

      const cleanTracking = cleanTrackingValue(it.tracking);
      const consignatarioTib =
        normalizeClientNameKey(it.consignatarioTib || it.cliente) || clienteActual;

      const nombreCell = j === idx
        ? {
            value: clienteActual,
            type: String,
            wrap: true,
            ...(runLength > 1 ? { rowSpan: runLength } : {}),
            ...greenCellBase,
          }
        : null;

      sheetData.push([
        nombreCell,
        {
          value: consignatarioTib,
          type: String,
          wrap: true,
          ...consigneeCellBase,
        },
        {
          value: pesoNum,
          type: Number,
          format: '#,##0.00',
          align: 'right' as const,
          ...blueCellBase,
        },
        { type: Number, ...precioCellBase },
        {
          value: it.wr || '',
          type: String,
          wrap: true,
          ...greenCellBase,
        },
        cleanTracking
          ? {
              value: cleanTracking,
              type: String,
              align: 'left' as const,
              wrap: true,
              ...blueCellBase,
            }
          : {
              align: 'left' as const,
              ...blueCellBase,
            },
      ]);
    }

    idx = runEnd;
  }

  const lastDataExcelRow = ordenadasPorInstructivo.length + 1;
  sheetData.push([
    { ...greenCellBase },
    { ...consigneeCellBase },
    {
      value: 'TOTAL',
      type: String,
      fontWeight: 'bold' as const,
      align: 'right' as const,
      ...blueCellBase,
    },
    {
      value: `SUM(D2:D${lastDataExcelRow})`,
      type: 'Formula',
      fontWeight: 'bold' as const,
      ...precioCellBase,
    },
    { ...greenCellBase },
    { ...blueCellBase },
  ]);

  return sheetData;
}

/**
 * Genera la planilla de cobros (.xlsx) con 3 hojas:
 *
 * 1. Hoja "Cruce Planilla":
 *    - Cada fila individual lleva explícitamente el nombre de a quién le pertenece ese WR.
 *    - Pesos individuales correspondientes, sin subtotales de clientes.
 *    - Separación con 3 espacios en blanco al final.
 *    - Sección final: Celdas con WRs agrupados (con '-' o '/'), nombres concatenados y pesos delimitados.
 *
 * 2. Hoja "Plantilla Cobros" (ej. "COBRO 22.09" o "COBRO 24.09"):
 *    - Formato oficial de Cobros agrupado alfabéticamente por cliente.
 *    - Incluye los WRs simples más las filas promovidas desde grupos Multi-WR coincidentes (full-match combinadas y partial-match extraídas).
 *    - Columna A libre (vacía, margen para operador).
 *    - Encabezados azul amex (#4472C4) y texto blanco: NOMBRE (B) | PESO (C) | PRECIO $ (D) | wr (E) | TRACKING (F).
 *    - Nombre del cliente solo en la primera celda por cada grupo de paquetes, sin combinar celdas (sin Merge & Center) para facilitar ordenamiento y filtrado.
 *    - Columna "PRECIO $" y fila "TOTAL": se calculan automáticamente si el cliente tiene tarifa personalizada en el Directorio (tarifaInfo.personalizada && tarifa > 0); de lo contrario quedan vacías para llenado manual.
 *    - Columna F con TRACKING al costado derecho del WR y separación limpia de 1 fila en blanco entre clientes.
 *    - Título centrado sin sufijo KMMQ.
 *
 * 3. Hoja "COBRO CONSOLIDADO":
 *    - Incluye las mismas filas de cobro (WRs simples + filas promovidas desde grupos Multi-WR coincidentes) respetando el orden original del instructivo (filaOriginal).
 *    - Tabla unificada desde columna A (NOMBRE | PESO | PRECIO $ | wr | tracking) con combinación vertical (rowSpan) solo en filas consecutivas del mismo cliente.
 *    - Columna PRECIO $ siempre vacía con formato contable USD para llenado manual y fila final TOTAL con fórmula =SUM(...).
 */
export function generarHojasPlanillaCobros(
  filas: FilaResultadoCobro[],
  nombreArchivo = `PLANILLA COBROS ${new Date().toISOString().slice(0, 10)}.xlsx`,
  opciones?: OpcionesExportarPlanilla
) {
  if (filas.length === 0) {
    throw new Error('No hay filas para exportar la planilla.');
  }

  const { tituloCobros, nombreHojaCobro, diaStr, mesStr, anioStr } = obtenerInfoFecha(
    opciones?.fechaReferencia || nombreArchivo
  );

  // 1. Separar filas individuales de filas con WRs agrupados (- o /)
  const filasSimples: FilaResultadoCobro[] = [];
  const filasAgrupadas: FilaResultadoCobro[] = [];

  for (const f of filas) {
    if (isGroupedWrRow(f)) {
      filasAgrupadas.push(f);
    } else {
      filasSimples.push(f);
    }
  }

  // Ordenar alfabéticamente por cliente dentro de cada sección
  filasSimples.sort((a, b) =>
    (a.cliente || '').localeCompare(b.cliente || '', 'es') || (a.wr || '').localeCompare(b.wr || '')
  );
  filasAgrupadas.sort((a, b) =>
    (a.cliente || '').localeCompare(b.cliente || '', 'es') || (a.wr || '').localeCompare(b.wr || '')
  );

  const usarPortal = Boolean(
    opciones?.resolveCuentaPortal && opciones?.agruparPorCuentaPortal !== false
  );
  const resolvePortalMatch = (tibName: string | null | undefined): PortalCuentaMatch | null => {
    if (!usarPortal || !opciones?.resolveCuentaPortal) return null;
    return opciones.resolveCuentaPortal(String(tibName || ''));
  };
  const resolveBillingName = usarPortal
    ? (tibName: string) => resolvePortalMatch(tibName)?.nombreCuenta || null
    : undefined;

  // Clasificar grupos contra cuentas efectivas de WRs simples, Cuentas Portal y grupos homogéneos recurrentes (2+)
  const simplesClientKeys = buildSimpleClientKeySet(filasSimples, resolveBillingName);
  const recurringGroupClientKeys = buildRecurringHomogeneousGroupClientKeySet(filasAgrupadas, resolveBillingName);
  const isPortalMatch = usarPortal ? (tibName: string) => Boolean(resolvePortalMatch(tibName)) : undefined;
  const clasificacionesGrupos = new Map<FilaResultadoCobro, MultiWrGroupClassification>();
  const filasPromovidasACobros: FilaResultadoCobro[] = [];

  for (const g of filasAgrupadas) {
    const cls = classifyMultiWrGroup(g, simplesClientKeys, resolveBillingName, {
      recurringGroupClientKeys,
      isPortalMatch,
    });
    clasificacionesGrupos.set(g, cls);
    if (cls.status === 'full-match' && cls.combinedBillingRow) {
      filasPromovidasACobros.push(cls.combinedBillingRow);
    } else if (cls.status === 'partial-match' && cls.extractedBillingRows.length > 0) {
      filasPromovidasACobros.push(...cls.extractedBillingRows);
    }
  }

  // Preparar filas simples para hojas de Cobro resolviendo Cuenta Portal y preservando Consignatario TIB
  const filasSimplesParaCobros: FilaResultadoCobro[] = filasSimples.map((f) => {
    const consignatarioTib = normalizeClientNameKey(f.consignatarioTib || f.cliente) || 'SIN NOMBRE';
    const cuentaEfectiva =
      resolveEffectiveBillingClientKey(consignatarioTib, resolveBillingName) || consignatarioTib;
    return {
      ...f,
      cliente: cuentaEfectiva,
      consignatarioTib,
    };
  });

  const filasParaCobrosRaw: FilaResultadoCobro[] = [...filasSimplesParaCobros, ...filasPromovidasACobros];
  const duplicateReport = detectDuplicateWrs(filas);
  const billingDedup = deduplicateBillingRowsByWr(filasParaCobrosRaw);
  const filasParaCobros: FilaResultadoCobro[] = billingDedup.rows;

  // =========================================================================
  // HOJA 1: "Cruce Planilla" (Referencia completa con agrupados al final)
  // =========================================================================
  const totalNormRows = filas.filter((f) => getRowNormalizedWrs(f).length > 0).length;
  const totalNormCodes = filas.reduce((acc, f) => acc + getRowNormalizedWrs(f).length, 0);
  const normalizationAuditRows: NormalizationAuditEntry[] = [];

  const headerRowCruce: Row = [
    { value: 'NOMBRE', fontWeight: 'bold' as const },
    { value: 'PESO', fontWeight: 'bold' as const },
    { value: 'CODIGO WAREHOUSE', fontWeight: 'bold' as const },
    { value: 'TRACKING', fontWeight: 'bold' as const },
    { value: 'TIPO DE PAQUETE', fontWeight: 'bold' as const },
    { value: 'OBSERVACIONES', fontWeight: 'bold' as const },
  ];

  const dataCruce: SheetData = [
    [
      {
        value: `CRUCE PLANILLA DE INSTRUCTIVO DE EMBARQUE — ${diaStr}/${mesStr}/${anioStr} (${filas.length} FILAS TOTALES)`,
        fontWeight: 'bold' as const,
        fontSize: 12,
      },
    ],
    ...(totalNormCodes > 0
      ? [
          [
            {
              value: `ℹ AVISO DE NORMALIZACIÓN: ${totalNormCodes} ${totalNormCodes === 1 ? 'código WR' : 'códigos WR'} (${totalNormRows} ${totalNormRows === 1 ? 'fila' : 'filas'} del instructivo) venían sin prefijo "WR" o con ceros incompletos y se completaron a WR000... — Filas en celeste y detalle al final de esta hoja`,
              columnSpan: 6,
              fontWeight: 'bold' as const,
              fontSize: 9.5,
              textColor: '#0C4A6E',
              backgroundColor: '#E0F2FE',
              align: 'left' as const,
              alignVertical: 'center' as const,
              wrap: true,
              height: 22,
              borderColor: '#0284C7',
              borderStyle: 'thin' as const,
            },
            null,
            null,
            null,
            null,
            null,
          ],
        ]
      : []),
    ...(duplicateReport.totalWrsUnicosRepetidos > 0
      ? [
          [
            {
              value: `⚠ AVISO DE WRS REPETIDOS: ${duplicateReport.totalWrsUnicosRepetidos} ${duplicateReport.totalWrsUnicosRepetidos === 1 ? 'código WR' : 'códigos WR'} se repiten (${duplicateReport.totalOcurrenciasExtra} ${duplicateReport.totalOcurrenciasExtra === 1 ? 'ocurrencia extra' : 'ocurrencias extras'}) — Esta hoja conserva TODAS las filas en lila para revisión del operador; en COBRO DD.MM y COBRO CONSOLIDADO solo pasa la 1ª ocurrencia elegible (omitida${billingDedup.omittedWrCount === 1 ? '' : 's'}: ${billingDedup.omittedWrCount})`,
              columnSpan: 6,
              fontWeight: 'bold' as const,
              fontSize: 9.5,
              textColor: '#581C87',
              backgroundColor: '#F3E8FF',
              align: 'left' as const,
              alignVertical: 'center' as const,
              wrap: true,
              height: 24,
              borderColor: '#7C3AED',
              borderStyle: 'thin' as const,
            },
            null,
            null,
            null,
            null,
            null,
          ],
        ]
      : []),
    [],
    headerRowCruce,
  ];

  // Sección 1: WRs individuales
  for (const it of filasSimples) {
    const nombreCliente = String(it.cliente || 'SIN NOMBRE').trim().toUpperCase();
    const pesoVal = typeof it.pesoTotal === 'number' && it.pesoTotal > 0
      ? { value: it.pesoTotal, type: Number, format: '#,##0.00' }
      : { value: it.pesoFormateado || '—', type: String };

    const normItems = getRowNormalizedWrs(it);
    const isNormalized = normItems.length > 0;
    for (const ni of normItems) {
      normalizationAuditRows.push({
        filaOriginal: it.filaOriginal || '—',
        original: ni.original,
        normalizado: ni.normalizado,
        motivo: ni.motivo,
        cliente: nombreCliente,
        ubicacion: 'WR Simple',
        encontrado: Boolean(it.encontrado),
      });
    }

    const simpleOccKey = makeWrOccurrenceKey(it.filaOriginal, 0);
    const dupOcc = duplicateReport.byOccurrenceKey.get(simpleOccKey);
    const isDuplicate = Boolean(dupOcc);
    const dupCobroStatus: 'kept' | 'omitted' | 'ineligible' = billingDedup.keptOccurrenceKeys.has(simpleOccKey)
      ? 'kept'
      : billingDedup.omittedOccurrenceKeys.has(simpleOccKey)
        ? 'omitted'
        : 'ineligible';
    const dupNote = dupOcc ? formatDuplicateWrNote(dupOcc, dupCobroStatus) : '';

    const normNote = formatWrNormalizationNote(normItems);
    const portalMatch = resolvePortalMatch(nombreCliente);
    const portalNote = portalMatch ? `Cuenta Portal: ${portalMatch.nombreCuenta}` : '';
    const obsParts = [it.observaciones || '', portalNote, normNote, dupNote].filter(Boolean);
    const obsValue = obsParts.join(' · ');

    const rowHighlightStyle = isDuplicate
      ? {
          backgroundColor: '#F3E8FF',
          borderColor: '#A855F7',
          borderStyle: 'thin' as const,
          alignVertical: 'center' as const,
        }
      : isNormalized
        ? {
            backgroundColor: '#E0F2FE',
            borderColor: '#7DD3FC',
            borderStyle: 'thin' as const,
            alignVertical: 'center' as const,
          }
        : {};
    const hasHighlight = isDuplicate || isNormalized;
    const accentTextColor = isDuplicate ? '#6B21A8' : '#0369A1';

    dataCruce.push([
      { ...rowHighlightStyle, value: nombreCliente, type: String },
      { ...rowHighlightStyle, ...pesoVal },
      {
        ...rowHighlightStyle,
        value: it.wr || '',
        type: String,
        ...(hasHighlight ? { fontWeight: 'bold' as const, textColor: accentTextColor } : {}),
      },
      it.tracking
        ? { ...rowHighlightStyle, value: it.tracking, type: String }
        : (hasHighlight ? { ...rowHighlightStyle } : null),
      it.tipo
        ? { ...rowHighlightStyle, value: it.tipo, type: String }
        : (hasHighlight ? { ...rowHighlightStyle } : null),
      obsValue
        ? {
            ...rowHighlightStyle,
            value: obsValue,
            type: String,
            ...(hasHighlight ? { fontWeight: 'bold' as const, textColor: accentTextColor, wrap: true } : {}),
          }
        : (hasHighlight ? { ...rowHighlightStyle } : null),
    ]);
  }

  // Separación: 3 espacios en blanco antes de los WRs agrupados
  if (filasAgrupadas.length > 0) {
    dataCruce.push([]);
    dataCruce.push([]);
    dataCruce.push([]);

    dataCruce.push([
      {
        value: `WRS AGRUPADOS (${filasAgrupadas.length} GRUPOS DE GUÍAS COMBINADAS EN EL INSTRUCTIVO — SEPARADOS POR FILAS CON SU RECUADRO)`,
        fontWeight: 'bold' as const,
        fontSize: 11,
      },
    ]);
    dataCruce.push(headerRowCruce);

    let grupoIndex = 0;
    for (const it of filasAgrupadas) {
      grupoIndex++;

      const cls = clasificacionesGrupos.get(it)!;
      const detallesList = cls.detalles;
      const cantPaquetes = detallesList.length;
      const filaOriginalStr = it.filaOriginal ? `FILA INSTRUCTIVO ${it.filaOriginal}` : `GRUPO ${grupoIndex}`;

      const fullMatchBannerSuffix =
        cls.promotionReason === 'portal-account'
          ? 'PASADO A COBRO (CUENTA PORTAL)'
          : cls.promotionReason === 'multi-group'
            ? 'PASADO A COBRO (REPETIDO 2+ WRs)'
            : 'PASADO COMPLETO A COBRO';
      const fullMatchSubtotalSuffix =
        cls.promotionReason === 'portal-account'
          ? `✓ MOVIDO A COBRO · PORTAL (${cantPaquetes}/${cantPaquetes})`
          : cls.promotionReason === 'multi-group'
            ? `✓ MOVIDO A COBRO · 2+ WRs (${cantPaquetes}/${cantPaquetes})`
            : `✓ MOVIDO A COBRO (${cantPaquetes}/${cantPaquetes})`;

      const groupPalette =
        cls.status === 'full-match'
          ? {
              headerBg: '#DCFCE7',
              rowBg: '#F0FDF4',
              borderColor: '#16A34A',
              headerTextColor: '#166534',
              bannerText: `✅ GRUPO ${grupoIndex} — ${filaOriginalStr} | ${cantPaquetes} PAQUETES ("${it.wr}") — ${fullMatchBannerSuffix}`,
              subtotalStatus: fullMatchSubtotalSuffix,
              subtotalTextColor: '#15803d',
            }
          : cls.status === 'partial-match'
            ? {
                headerBg: '#FFEDD5',
                rowBg: '#FFFBEB',
                borderColor: '#EA580C',
                headerTextColor: '#9A3412',
                bannerText: `⚡ GRUPO ${grupoIndex} — ${filaOriginalStr} | ${cantPaquetes} PAQUETES ("${it.wr}") — PARCIAL: ${cls.matchedCount} A COBRO · ${cls.pendingCount} PENDIENTE`,
                subtotalStatus: `⚡ ${cls.matchedCount} A COBRO / ${cls.pendingCount} PENDIENTE`,
                subtotalTextColor: '#c2410c',
              }
            : {
                headerBg: '#FEF3C7',
                rowBg: '#FFFBEB',
                borderColor: '#D97706',
                headerTextColor: '#92400E',
                bannerText: `📦 GRUPO ${grupoIndex} — ${filaOriginalStr} | ${cantPaquetes} PAQUETES ("${it.wr}") — SIN COINCIDENCIA EN SIMPLES`,
                subtotalStatus: it.encontrado ? '⚠ SIN WR SIMPLE (NO PASADO A COBRO)' : '⚠ MATCH PARCIAL O PENDIENTE',
                subtotalTextColor: '#b45309',
              };

      // Fila vacía de separación antes de cada recuadro para que respire visualmente
      dataCruce.push([]);

      // 1. Fila de Encabezado del Recuadro de Grupo (span 6 columnas)
      dataCruce.push([
        {
          value: groupPalette.bannerText,
          columnSpan: 6,
          fontWeight: 'bold' as const,
          fontSize: 10.5,
          textColor: groupPalette.headerTextColor,
          backgroundColor: groupPalette.headerBg,
          align: 'left' as const,
          alignVertical: 'center' as const,
          height: 22,
          borderColor: groupPalette.borderColor,
          borderStyle: 'thin' as const,
          topBorderStyle: 'medium' as const,
          leftBorderStyle: 'medium' as const,
          rightBorderStyle: 'medium' as const,
        },
        null,
        null,
        null,
        null,
        null,
      ]);

      // 2. Filas individuales de cada WR dentro del recuadro
      const groupNormItems = getRowNormalizedWrs(it);
      let sumaPesosGrupo = 0;
      let tienePesos = false;

      for (let i = 0; i < detallesList.length; i++) {
        const d = detallesList[i];
        const nombreCliente = String(d.cliente || it.cliente || 'SIN NOMBRE').trim().toUpperCase();

        const childWrNorm = normalizeInstructivoWrToken(d.wr);
        const childNormItem = groupNormItems.find((ni) => ni.normalizado === childWrNorm);
        if (childNormItem) {
          const statusLabel =
            cls.status === 'full-match'
              ? 'Pasado completo'
              : cls.status === 'partial-match'
                ? (d.matchesSimple ? 'Parcial a cobro' : 'Parcial pendiente')
                : 'Sin WR simple';
          normalizationAuditRows.push({
            filaOriginal: it.filaOriginal || '—',
            original: childNormItem.original,
            normalizado: childNormItem.normalizado,
            motivo: childNormItem.motivo,
            cliente: nombreCliente,
            ubicacion: `Grupo ${grupoIndex} (${statusLabel})`,
            encontrado: Boolean(d.encontrado),
          });
        }

        let pesoVal: { value: number | string; type: typeof Number | typeof String; format?: string };
        if (typeof d.peso === 'number' && d.peso > 0) {
          pesoVal = { value: d.peso, type: Number, format: '#,##0.00' };
          sumaPesosGrupo += d.peso;
          tienePesos = true;
        } else {
          pesoVal = { value: '—', type: String };
        }

        const childOccKey = makeWrOccurrenceKey(it.filaOriginal, d.origDetalleIndex ?? i);
        const childDupOcc = duplicateReport.byOccurrenceKey.get(childOccKey);
        const isChildDuplicate = Boolean(childDupOcc);
        const childDupCobroStatus: 'kept' | 'omitted' | 'ineligible' = billingDedup.keptOccurrenceKeys.has(childOccKey)
          ? 'kept'
          : billingDedup.omittedOccurrenceKeys.has(childOccKey)
            ? 'omitted'
            : 'ineligible';
        const childDupNote = childDupOcc ? formatDuplicateWrNote(childDupOcc, childDupCobroStatus) : '';

        const rowBg = isChildDuplicate
          ? '#F3E8FF'
          : cls.status === 'partial-match'
            ? (d.matchesSimple ? '#DCFCE7' : '#FEE2E2')
            : groupPalette.rowBg;
        const rowTextColor = isChildDuplicate
          ? '#6B21A8'
          : cls.status === 'partial-match'
            ? (d.matchesSimple ? '#166534' : '#991B1B')
            : undefined;
        const baseObsNote =
          cls.status === 'full-match'
            ? (it.observaciones
                ? `${it.observaciones} · ${childDupCobroStatus === 'omitted' ? 'Omitido en Cobro (repetido)' : '✓ Pasado a Cobro'}`
                : (childDupCobroStatus === 'omitted' ? 'Omitido en Cobro (repetido)' : '✓ Pasado a Cobro'))
            : cls.status === 'partial-match'
              ? (d.matchesSimple
                  ? (it.observaciones
                      ? `${it.observaciones} · ${childDupCobroStatus === 'omitted' ? 'Omitido en Cobro (repetido)' : '✓ PASADO A COBRO'}`
                      : (childDupCobroStatus === 'omitted' ? 'Omitido en Cobro (repetido)' : '✓ PASADO A COBRO'))
                  : (it.observaciones ? `${it.observaciones} · ⚠ PENDIENTE (SIN WR SIMPLE)` : '⚠ PENDIENTE (SIN WR SIMPLE)'))
              : (it.observaciones || '');
        const childPortalMatch = resolvePortalMatch(nombreCliente);
        const childPortalNote = childPortalMatch ? `Cuenta Portal: ${childPortalMatch.nombreCuenta}` : '';
        const childNormText = childNormItem
          ? `WR original: ${childNormItem.original} → ${childNormItem.normalizado}`
          : '';
        const obsNote = [baseObsNote, childPortalNote, childNormText, childDupNote].filter(Boolean).join(' · ');

        const baseStyle = {
          backgroundColor: rowBg,
          borderColor: groupPalette.borderColor,
          borderStyle: 'thin' as const,
          alignVertical: 'center' as const,
          height: 20,
        };

        dataCruce.push([
          // Col 0: NOMBRE (Borde izquierdo medium para cerrar el recuadro por la izquierda)
          {
            ...baseStyle,
            value: nombreCliente,
            type: String,
            ...(rowTextColor ? { textColor: rowTextColor, fontWeight: 'bold' as const } : {}),
            leftBorderStyle: 'medium' as const,
          },
          // Col 1: PESO
          {
            ...baseStyle,
            ...pesoVal,
            align: 'center' as const,
            fontWeight: 'bold' as const,
            textColor: isChildDuplicate
              ? '#6B21A8'
              : cls.status === 'partial-match' && !d.matchesSimple
                ? '#991B1B'
                : '#047857',
          },
          // Col 2: CODIGO WAREHOUSE
          {
            ...baseStyle,
            value: d.wr || '',
            type: String,
            align: 'center' as const,
            fontWeight: 'bold' as const,
            ...(rowTextColor ? { textColor: rowTextColor } : {}),
          },
          // Col 3: TRACKING
          {
            ...baseStyle,
            value: cleanTrackingValue(d.tracking) || '—',
            type: String,
            align: 'center' as const,
          },
          // Col 4: TIPO DE PAQUETE
          {
            ...baseStyle,
            value: d.tipo || it.tipo || 'CAJA',
            type: String,
            align: 'center' as const,
          },
          // Col 5: OBSERVACIONES (Borde derecho medium para cerrar el recuadro por la derecha)
          {
            ...baseStyle,
            value: obsNote,
            type: String,
            ...(childNormItem || isChildDuplicate ? { wrap: true } : {}),
            ...(rowTextColor ? { textColor: rowTextColor, fontWeight: 'bold' as const } : {}),
            rightBorderStyle: 'medium' as const,
          },
        ]);
      }

      // 3. Fila de Subtotal de Peso del Grupo (Cierre inferior del recuadro)
      const pesoTotalGrupo = tienePesos
        ? Math.round(sumaPesosGrupo * 100) / 100
        : (it.pesoTotal || 0);

      const subtotalStyle = {
        backgroundColor: groupPalette.headerBg,
        borderColor: groupPalette.borderColor,
        borderStyle: 'thin' as const,
        bottomBorderStyle: 'medium' as const,
        alignVertical: 'center' as const,
        height: 21,
      };

      dataCruce.push([
        // Col 0: Etiqueta Subtotal
        {
          ...subtotalStyle,
          value: `SUBTOTAL GRUPO ${grupoIndex} (${cantPaquetes} PAQUETES):`,
          type: String,
          align: 'right' as const,
          fontWeight: 'bold' as const,
          fontSize: 9.5,
          textColor: groupPalette.headerTextColor,
          leftBorderStyle: 'medium' as const,
        },
        // Col 1: Peso Total del Grupo
        {
          ...subtotalStyle,
          value: pesoTotalGrupo > 0 ? pesoTotalGrupo : (it.pesoFormateado || '—'),
          type: pesoTotalGrupo > 0 ? Number : String,
          format: pesoTotalGrupo > 0 ? '#,##0.00' : undefined,
          align: 'center' as const,
          fontWeight: 'bold' as const,
          textColor: '#047857',
        },
        // Col 2: Estado general del grupo
        {
          ...subtotalStyle,
          value: groupPalette.subtotalStatus,
          type: String,
          align: 'center' as const,
          fontWeight: 'bold' as const,
          fontSize: 9,
          textColor: groupPalette.subtotalTextColor,
        },
        // Col 3: Celda original
        {
          ...subtotalStyle,
          value: it.wrOriginal && it.wrOriginal !== it.wr ? `Original instructivo: ${it.wrOriginal}` : `Original: ${it.wr}`,
          type: String,
          fontSize: 8.5,
          textColor: '#64748b',
        },
        // Col 4: Tipo
        {
          ...subtotalStyle,
          value: '',
          type: String,
        },
        // Col 5: Borde derecho
        {
          ...subtotalStyle,
          value: '',
          type: String,
          rightBorderStyle: 'medium' as const,
        },
      ]);
    }
  }

  // Tabla detallada de auditoría de WRs normalizados al final de Cruce Planilla
  appendNormalizationAuditSection(dataCruce, normalizationAuditRows, totalNormRows);

  // Tabla detallada de auditoría de WRs repetidos al final de Cruce Planilla
  appendDuplicateAuditSection(dataCruce, duplicateReport, billingDedup);

  // =========================================================================
  // HOJA 2: "Plantilla Cobros" (TAL CUAL como archivo COBRO 22.09)
  // Incluye WRs simples + los promovidos desde grupos coincidentes.
  // Columna A libre. Columna B: NOMBRE, C: PESO, D: PRECIO $, E: wr, F: TRACKING.
  // Sin cálculo de precio (libre para operador). Título sin KMMQ.
  // =========================================================================
  const gruposPorCliente = new Map<string, FilaResultadoCobro[]>();
  for (const it of filasParaCobros) {
    const key = normalizeClientNameKey(it.cliente) || 'SIN NOMBRE';
    if (!gruposPorCliente.has(key)) {
      gruposPorCliente.set(key, []);
    }
    gruposPorCliente.get(key)!.push(it);
  }

  const clientesOrdenados = Array.from(gruposPorCliente.keys()).sort((a, b) =>
    a.localeCompare(b, 'es')
  );

  const dataCobros: SheetData = [
    // Fila 1: Columna A libre, Título general centrado sobre las 6 columnas B..G (sin KMMQ)
    [
      null, // Columna A libre
      {
        value: tituloCobros,
        columnSpan: 6,
        fontWeight: 'bold' as const,
        fontSize: 13,
        align: 'center' as const,
        alignVertical: 'center' as const,
        height: 26,
      },
      null,
      null,
      null,
      null,
      null,
    ],
  ];

  for (const clienteNombre of clientesOrdenados) {
    const items = gruposPorCliente.get(clienteNombre) || [];
    const n = items.length;
    if (n === 0) continue;

    // Fila cabecera del cliente (Col A libre | B: NOMBRE | C: CONSIGNATARIO TIB | D: PESO | E: PRECIO $ | F: wr | G: TRACKING)
    dataCobros.push([
      null, // Columna A libre
      {
        value: 'NOMBRE',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
        height: 20,
      },
      {
        value: 'CONSIGNATARIO',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        value: 'PESO ',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        value: 'PRECIO $',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        value: 'wr',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        value: 'TRACKING',
        fontWeight: 'bold' as const,
        backgroundColor: '#4472C4',
        textColor: '#ffffff',
        align: 'center' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
    ]);

    // Tarifa personalizada asignada al cliente desde el Directorio
    const tarifaInfo = opciones?.getTarifaCliente ? opciones.getTarifaCliente(clienteNombre) : null;
    const tieneTarifa = Boolean(tarifaInfo && tarifaInfo.personalizada && tarifaInfo.tarifa > 0);
    const tarifaPorKg = tieneTarifa ? tarifaInfo!.tarifa : null;
    let sumaPrecioTotal = 0;

    // Filas de datos para cada WR individual
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const pesoNum = typeof it.pesoTotal === 'number' && it.pesoTotal > 0
        ? it.pesoTotal
        : parseMoneyOrZero(it.pesoFormateado);

      const precioFila = tieneTarifa && pesoNum > 0
        ? roundMoney(pesoNum * tarifaPorKg!)
        : null;

      if (precioFila !== null) {
        sumaPrecioTotal += precioFila;
      }

      const consignatarioTibDisplay =
        normalizeClientNameKey(it.consignatarioTib || it.cliente) || clienteNombre;

      dataCobros.push([
        null, // Columna A libre
        i === 0
          ? {
              value: clienteNombre,
              align: 'center' as const,
              alignVertical: 'center' as const,
              borderColor: '#000000',
              borderStyle: 'thin' as const,
            }
          : {
              // Celdas subsiguientes sin combinar (sin Merge & Center), vacías con borde individual
              borderColor: '#000000',
              borderStyle: 'thin' as const,
            },
        {
          value: consignatarioTibDisplay,
          type: String,
          wrap: true,
          align: 'center' as const,
          alignVertical: 'center' as const,
          borderColor: '#000000',
          borderStyle: 'thin' as const,
        },
        {
          value: pesoNum,
          type: Number,
          format: '#,##0.00',
          align: 'center' as const,
          alignVertical: 'center' as const,
          borderColor: '#000000',
          borderStyle: 'thin' as const,
        },
        // PRECIO $: Calculado con la tarifa cruzada o vacío para llenado manual si no tiene tarifa
        precioFila !== null
          ? {
              value: precioFila,
              type: Number,
              format: '$#,##0.00',
              align: 'center' as const,
              alignVertical: 'center' as const,
              borderColor: '#000000',
              borderStyle: 'thin' as const,
            }
          : {
              borderColor: '#000000',
              borderStyle: 'thin' as const,
            },
        {
          value: it.wr || '',
          type: String,
          wrap: true,
          align: 'center' as const,
          alignVertical: 'center' as const,
          borderColor: '#000000',
          borderStyle: 'thin' as const,
        },
        {
          value: cleanTrackingValue(it.tracking),
          type: String,
          wrap: true,
          align: 'center' as const,
          alignVertical: 'center' as const,
          borderColor: '#000000',
          borderStyle: 'thin' as const,
        },
      ]);
    }

    // Fila TOTAL del cliente (PRECIO $ total calculado si tiene tarifa asignada; vacío si es manual)
    dataCobros.push([
      null, // Columna A libre
      {
        value: 'TOTAL',
        fontWeight: 'bold' as const,
        align: 'right' as const,
        alignVertical: 'center' as const,
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      {
        borderColor: '#000000',
        borderStyle: 'thin' as const,
      },
      tieneTarifa && sumaPrecioTotal > 0
        ? {
            value: Math.round(sumaPrecioTotal * 100) / 100,
            type: Number,
            format: '$#,##0.00',
            fontWeight: 'bold' as const,
            align: 'center' as const,
            alignVertical: 'center' as const,
            borderColor: '#000000',
            borderStyle: 'thin' as const,
          }
        : {
            borderColor: '#000000',
            borderStyle: 'thin' as const,
          },
      null, // Col F (wr)
      null, // Col G (TRACKING)
    ]);

    // Fila en blanco de separación entre clientes
    dataCobros.push([]);
  }

  // =========================================================================
  // HOJA 3: "COBRO CONSOLIDADO" (Tabla continua desde Columna A, simples + promovidos)
  // =========================================================================
  const dataCobroConsolidado = buildCobroConsolidadoSheetData(filasParaCobros);

  // =========================================================================
  // EXPORTAR LIBRO CON LAS 3 HOJAS
  // =========================================================================
  const sheets = [
    {
      sheet: 'Cruce Planilla',
      data: dataCruce,
      columns: [
        { width: 44 }, // NOMBRE / FILA INSTRUCTIVO
        { width: 22 }, // PESO / VALOR ORIGINAL
        { width: 32 }, // CODIGO WAREHOUSE / WR NORMALIZADO
        { width: 36 }, // TRACKING / CLIENTE TIB
        { width: 22 }, // TIPO DE PAQUETE / UBICACION EN CRUCE
        { width: 36 }, // OBSERVACIONES / MOTIVO Y ESTADO
      ],
    },
    {
      sheet: nombreHojaCobro.slice(0, 31),
      data: dataCobros,
      columns: [
        { width: 14 }, // A: Libre / Vacía
        { width: 34 }, // B: NOMBRE (Cuenta Portal o Cliente TIB)
        { width: 38 }, // C: CONSIGNATARIO TIB
        { width: 14 }, // D: PESO
        { width: 16 }, // E: PRECIO $
        { width: 26 }, // F: wr
        { width: 34 }, // G: TRACKING
      ],
    },
    {
      sheet: 'COBRO CONSOLIDADO',
      data: dataCobroConsolidado,
      columns: [
        { width: 32 }, // A: NOMBRE (Cuenta Portal o Cliente TIB)
        { width: 36 }, // B: CONSIGNATARIO TIB
        { width: 12 }, // C: PESO
        { width: 15 }, // D: PRECIO $
        { width: 24 }, // E: wr
        { width: 38 }, // F: tracking
      ],
    },
  ];

  const nombreFinal = nombreArchivo.toLowerCase().endsWith('.xlsx')
    ? nombreArchivo
    : `${nombreArchivo}.xlsx`;

  return { sheets, nombreFinal, nombreHojaCobro, dataCruce, dataCobros, dataCobroConsolidado };
}

/**
 * Descarga en el navegador o genera el archivo Excel con las 3 hojas
 */
export async function exportarPlanillaCobros(
  filas: FilaResultadoCobro[],
  nombreArchivo = `PLANILLA COBROS ${new Date().toISOString().slice(0, 10)}.xlsx`,
  opciones?: OpcionesExportarPlanilla
): Promise<void> {
  const { sheets, nombreFinal } = generarHojasPlanillaCobros(filas, nombreArchivo, opciones);

  if (typeof window !== 'undefined') {
    await writeXlsxFile(sheets).toFile(nombreFinal);
  } else {
    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    await writeXlsxFileNode(sheets).toFile(nombreFinal);
  }
}
