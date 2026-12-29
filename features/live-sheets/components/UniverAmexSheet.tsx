'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createUniver, LocaleType, mergeLocales } from '@univerjs/presets';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import UniverPresetSheetsCoreEsES from '@univerjs/preset-sheets-core/locales/es-ES';
import '@univerjs/preset-sheets-core/lib/index.css';

import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import UniverPresetSheetsFilterEsES from '@univerjs/preset-sheets-filter/locales/es-ES';
import '@univerjs/preset-sheets-filter/lib/index.css';

import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import UniverPresetSheetsSortEsES from '@univerjs/preset-sheets-sort/locales/es-ES';
import '@univerjs/preset-sheets-sort/lib/index.css';

import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import UniverPresetSheetsFindReplaceEsES from '@univerjs/preset-sheets-find-replace/locales/es-ES';
import '@univerjs/preset-sheets-find-replace/lib/index.css';

import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import UniverPresetSheetsDataValidationEsES from '@univerjs/preset-sheets-data-validation/locales/es-ES';
import '@univerjs/preset-sheets-data-validation/lib/index.css';

import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import UniverPresetSheetsConditionalFormattingEsES from '@univerjs/preset-sheets-conditional-formatting/locales/es-ES';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';

import { supabase } from '@/lib/supabase/client';
import { soundEffects } from '@/lib/audio/soundEffects';
import { useTheme } from '@/components/providers/ThemeProvider';
import { ItemCotejo, Paquete, TipoEstadoItemCotejo } from '@/types';
import {
  ActiveCell,
  CellSelectionRange,
  SheetRow,
  SheetTemplateMode,
  SPREADSHEET_COLUMNS
} from '../types';
import {
  extractCellDisplayText,
  extractLast6Digits,
  extractNormalizedDigits,
  getCodeLookupKeys,
  sanitizeScanInput,
  splitManifestCodes
} from '../utils/codeFormatters';
import { formatEstadoAmexLabel } from '../hooks/useLiveSheetsData';
import {
  attachUniverDragAutoScroll,
  computeFollowScrollTarget
} from '../utils/univerAutoScroll';
import {
  DESKTOP_BURST_AUTO_COMMIT_DELAY_MS,
  DESKTOP_BURST_KEY_INTERVAL_MS,
  DESKTOP_BURST_MIN_STREAK_FOR_AUTO_COMMIT,
  isDesktopScanColumn,
  shouldAbsorbDesktopTrailingTerminator,
  shouldArmDesktopPostBurstAbsorb,
  shouldDesktopCommitOnSpace
} from '../utils/desktopScanGuard';
import {
  applySingleScanToCotejoFastIndex,
  buildCotejoFastIndex,
  matchCodeInCotejoFastIndex,
  type CotejoFastIndex
} from '../utils/cotejoFastIndex';
import type { PendingRowSyncOp } from '../utils/sheetOfflineQueue';

export interface SheetOfflineSyncBridge {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  lastSyncError: string | null;
  clearSyncError: () => void;
  syncCompletedTick: number;
  inFlightOpsRef: React.MutableRefObject<number>;
  enqueueRows: (ops: PendingRowSyncOp[], hojaId?: string) => void;
  retryNow: () => void;
}

export interface UniverAmexSheetProps {
  activeHojaId: string;
  templateMode?: SheetTemplateMode;
  docTitle: string;
  isLoadingItems: boolean;
  items: ItemCotejo[];
  setItems: React.Dispatch<React.SetStateAction<ItemCotejo[]>>;
  sheetRows: SheetRow[];
  paquetes: Paquete[];
  operatorName: string;
  extraCells: Record<string, string>;
  setExtraCells: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  persistExtraCells: (nextExtra: Record<string, string>) => Promise<void>;
  resolveScannedCodeMatch: (
    scannedText: string,
    targetItemIndex?: number
  ) => {
    cleanCode: string;
    cleanDigits: string;
    isMatch: boolean;
    clientName: string;
    hasValidName: boolean;
    resolvedName: string;
  };
  playScanFeedback: (
    isMatch: boolean,
    hasValidName: boolean,
    clientName: string
  ) => void;
  activeCell: ActiveCell;
  setActiveCell: React.Dispatch<React.SetStateAction<ActiveCell>>;
  setSelectionRange: React.Dispatch<React.SetStateAction<CellSelectionRange | null>>;
  broadcastActiveCell: (col: string, row: number) => void;
  offlineSync?: SheetOfflineSyncBridge;
  showFormatRibbon?: boolean;
  openFindRef?: React.MutableRefObject<(() => void) | null>;
}

const COTEJO_HEADERS = [
  'NOMBRE',
  'CODIGO WAREHOUSE',
  'CODIGO TIB',
  'CODIGO ESCANEADO',
  'ESTADO',
  'NOMBRE ESCANEADO'
];

const WR_LOOKUP_HEADERS = [
  'CODIGO WR',
  'NOMBRE CLIENTE',
  'TRACKING',
  'PESO (KG)',
  'UBICACIÓN',
  'ESTADO AMEX'
];

const STYLE_SET_LIGHT = {
  header: {
    bg: { rgb: '#f1f5f9' },
    cl: { rgb: '#0f172a' },
    bl: 1,
    fs: 10,
    vt: 2,
    ht: 1,
    bd: {
      b: { s: 2, cl: { rgb: '#94a3b8' } },
      r: { s: 1, cl: { rgb: '#cbd5e1' } }
    }
  },
  manifestFound: {
    bg: { rgb: '#d1fae5' },
    cl: { rgb: '#065f46' },
    bl: 1,
    fs: 10,
    vt: 2,
    ht: 1
  },
  manifestNormal: {
    bg: null,
    cl: { rgb: '#0f172a' },
    bl: 0,
    fs: 10,
    vt: 2,
    ht: 1
  },
  tibNormal: {
    bg: { rgb: '#f8fafc' },
    cl: { rgb: '#475569' },
    bl: 1,
    fs: 10,
    vt: 2,
    ht: 1
  },
  scanFound: {
    bg: { rgb: '#dcfce7' },
    cl: { rgb: '#15803d' },
    bl: 1,
    fs: 10,
    vt: 2,
    ht: 1
  },
  scanNotFound: {
    bg: { rgb: '#fee2e2' },
    cl: { rgb: '#b91c1c' },
    bl: 1,
    fs: 10,
    vt: 2,
    ht: 1
  },
  cellDefault: {
    bg: null,
    cl: { rgb: '#1e293b' },
    bl: 0,
    fs: 10,
    vt: 2,
    ht: 1
  },
  cellTyping: {
    bg: { rgb: '#eff6ff' },
    cl: { rgb: '#0f172a' },
    bl: 0,
    fs: 10,
    vt: 2,
    ht: 1
  }
};

// Estilos limpios de hoja de cálculo en blanco (estilo Excel / Google Sheets con chrome oscuro alrededor)

// Paleta activa de estilos Univer en pantalla (lienzo blanco nítido, solo visual; no afecta exportaciones .xlsx)
let STYLE_HEADER = STYLE_SET_LIGHT.header;
let STYLE_MANIFEST_FOUND = STYLE_SET_LIGHT.manifestFound;
let STYLE_MANIFEST_NORMAL = STYLE_SET_LIGHT.manifestNormal;
let STYLE_TIB_NORMAL = STYLE_SET_LIGHT.tibNormal;
let STYLE_SCAN_FOUND = STYLE_SET_LIGHT.scanFound;
let STYLE_SCAN_NOT_FOUND = STYLE_SET_LIGHT.scanNotFound;
let STYLE_CELL_DEFAULT = STYLE_SET_LIGHT.cellDefault;
let STYLE_CELL_TYPING = STYLE_SET_LIGHT.cellTyping;

function syncUniverStylePalette(_isDark: boolean) {
  void _isDark;
  STYLE_HEADER = STYLE_SET_LIGHT.header;
  STYLE_MANIFEST_FOUND = STYLE_SET_LIGHT.manifestFound;
  STYLE_MANIFEST_NORMAL = STYLE_SET_LIGHT.manifestNormal;
  STYLE_TIB_NORMAL = STYLE_SET_LIGHT.tibNormal;
  STYLE_SCAN_FOUND = STYLE_SET_LIGHT.scanFound;
  STYLE_SCAN_NOT_FOUND = STYLE_SET_LIGHT.scanNotFound;
  STYLE_CELL_DEFAULT = STYLE_SET_LIGHT.cellDefault;
  STYLE_CELL_TYPING = STYLE_SET_LIGHT.cellTyping;
}

// CellValueType.STRING = 1 en Univer (evita que códigos numéricos como "000517637" o "517637" pierdan ceros o se alineen a la derecha)
const CELL_TYPE_STRING = 1;

function getMaxItemOrder(list: ItemCotejo[]): number {
  let maxOrder = list.length;
  for (let i = 0; i < list.length; i++) {
    const ord = list[i]?.orden || 0;
    if (ord > maxOrder) maxOrder = ord;
  }
  return maxOrder;
}

/**
 * Construye las 6 celdas A..F de una fila limpiando explícitamente `p: null`
 * para que ningún formato rich-text pegado desde Excel/Google Sheets bloquee el color o valor.
 */
function buildRowCells(row: {
  nombre: string;
  codigoWarehouse: string;
  codigoTib: string;
  codigoEscaneado: string;
  estado: string;
  nombreEscaneado: string;
  isManifestFound?: boolean;
}) {
  const isManifestFound = !!row.isManifestFound;
  const isScanFound = row.estado === 'ENCONTRADO';
  const isScanNotFound = row.estado === 'NO ENCONTRADO';

  const scanStyle = isScanFound
    ? STYLE_SCAN_FOUND
    : isScanNotFound
    ? STYLE_SCAN_NOT_FOUND
    : STYLE_CELL_DEFAULT;

  return [
    { v: row.nombre || '', t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_DEFAULT },
    {
      v: row.codigoWarehouse || '',
      t: CELL_TYPE_STRING,
      p: null,
      s: isManifestFound ? STYLE_MANIFEST_FOUND : STYLE_MANIFEST_NORMAL
    },
    {
      v: row.codigoTib || '',
      t: CELL_TYPE_STRING,
      p: null,
      s: isManifestFound
        ? STYLE_MANIFEST_FOUND
        : row.codigoTib
        ? STYLE_TIB_NORMAL
        : STYLE_CELL_DEFAULT
    },
    { v: row.codigoEscaneado || '', t: CELL_TYPE_STRING, p: null, s: scanStyle },
    { v: row.estado || '', t: CELL_TYPE_STRING, p: null, s: scanStyle },
    { v: row.nombreEscaneado || '', t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_DEFAULT }
  ];
}

/**
 * Construye las 6 celdas A..F de una fila para la plantilla Escáner WR Consulta BD (WR_LOOKUP)
 */
function buildLookupRowCells(row: {
  codigoWarehouse: string;
  nombre: string;
  codigoTib: string;
  pesoKg?: string;
  ubicacion?: string;
  estadoAmexLabel?: string;
  estado?: string;
}) {
  const isFound = row.estado === 'ENCONTRADO';
  const isNotFound = row.estado === 'NO ENCONTRADO';

  const statusStyle = isFound
    ? STYLE_SCAN_FOUND
    : isNotFound
    ? STYLE_SCAN_NOT_FOUND
    : STYLE_CELL_DEFAULT;

  return [
    { v: row.codigoWarehouse || '', t: CELL_TYPE_STRING, p: null, s: statusStyle },
    {
      v: row.nombre || '',
      t: CELL_TYPE_STRING,
      p: null,
      s: isFound ? STYLE_MANIFEST_FOUND : isNotFound ? STYLE_SCAN_NOT_FOUND : STYLE_CELL_DEFAULT
    },
    {
      v: row.codigoTib || '',
      t: CELL_TYPE_STRING,
      p: null,
      s: isFound && row.codigoTib ? STYLE_TIB_NORMAL : STYLE_CELL_DEFAULT
    },
    { v: row.pesoKg || '', t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_DEFAULT },
    {
      v: row.ubicacion || '',
      t: CELL_TYPE_STRING,
      p: null,
      s: isFound ? STYLE_MANIFEST_FOUND : STYLE_CELL_DEFAULT
    },
    { v: row.estadoAmexLabel || '', t: CELL_TYPE_STRING, p: null, s: statusStyle }
  ];
}

/**
 * Limpia saltos de línea y espacios invisibles de valores leídos de celdas (incluyendo rich text `p`).
 */
function cleanCellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function computeRowSignature(cells: Array<{ v: string; s: any }>): string {
  return cells
    .map(c => `${c.v ?? ''}§${c.s?.bg?.rgb ?? ''}§${c.s?.cl?.rgb ?? ''}`)
    .join('|');
}

export default function UniverAmexSheet({
  activeHojaId,
  templateMode = 'COTEJO',
  docTitle,
  isLoadingItems,
  items,
  setItems,
  sheetRows,
  paquetes,
  operatorName,
  extraCells,
  setExtraCells,
  persistExtraCells,
  playScanFeedback,
  setActiveCell,
  setSelectionRange,
  broadcastActiveCell,
  offlineSync,
  showFormatRibbon = true,
  openFindRef
}: UniverAmexSheetProps) {
  const { isDark } = useTheme();
  // La cuadrícula Univer permanece siempre en lienzo blanco nítido (estilo Excel Dark Chrome + hoja blanca)
  // para evitar la inversión automática de colores de UniverJS y garantizar legibilidad máxima en cotejo.
  void isDark;
  syncUniverStylePalette(false);

  const hostRef = useRef<HTMLDivElement>(null);
  const univerAPIRef = useRef<any>(null);
  const programmaticValueDepthRef = useRef<number>(0);
  const programmaticSelectionDepthRef = useRef<number>(0);
  const isBufferedCommitActiveRef = useRef<boolean>(false);
  const bufferedCommitCoordRef = useRef<{ row: number; col: number } | null>(null);
  const lastAutoCommitAtRef = useRef<number>(0);
  const isLocalExtraEditRef = useRef<boolean>(false);
  const previousRowCountRef = useRef<number>(0);
  const rowSignaturesRef = useRef<string[]>([]);
  const cotejoFastIndexRef = useRef<CotejoFastIndex | null>(null);
  const dbSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightDbOpsRef = useRef<number>(0);
  const pendingExternalSyncRef = useRef<boolean>(false);
  const [cloudSyncDoneTick, setCloudSyncDoneTick] = useState(0);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const withProgrammaticValue = (fn: () => void) => {
    programmaticValueDepthRef.current += 1;
    try {
      fn();
    } finally {
      programmaticValueDepthRef.current = Math.max(0, programmaticValueDepthRef.current - 1);
    }
  };

  const withProgrammaticSelection = (fn: () => void) => {
    programmaticSelectionDepthRef.current += 1;
    try {
      fn();
    } finally {
      programmaticSelectionDepthRef.current = Math.max(0, programmaticSelectionDepthRef.current - 1);
    }
  };

  // Interceptor de Ráfaga para Pistola Lectora USB/Bluetooth HID (0ms de pérdida de caracteres y soporte 5+ WRs/seg)
  const cursorCoordRef = useRef<{ row: number; col: number }>({
    row: templateMode === 'BLANK' ? 0 : 1,
    col: templateMode === 'COTEJO' ? 3 : 0
  });
  const isManualEditorOpenRef = useRef<boolean>(false);
  const liveScanBufferRef = useRef<string>('');
  const isBufferEditingRef = useRef<boolean>(false);
  const liveBufferStartCoordRef = useRef<{ row: number; col: number } | null>(null);
  const preBufferSnapshotRef = useRef<{
    row: number;
    col: number;
    text: string;
    isFormula: boolean;
  } | null>(null);
  const lastKeyTimeRef = useRef<number>(0);
  const rapidKeyStreakRef = useRef<number>(0);
  const peakBurstStreakRef = useRef<number>(0);
  const burstAutoCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRafRef = useRef<number | null>(null);

  // Índice O(1) de paquetes por WR y dígitos para consultas instantáneas (< 0.01ms)
  const paquetesByWrMap = useMemo(() => {
    const map = new Map<string, Paquete>();
    for (const p of paquetes) {
      if (!p.numeroReciboBodega) continue;
      for (const key of getCodeLookupKeys(p.numeroReciboBodega)) {
        if (!map.has(key)) map.set(key, p);
      }
    }
    return map;
  }, [paquetes]);

  const paquetesByWrMapRef = useRef<Map<string, Paquete>>(paquetesByWrMap);
  paquetesByWrMapRef.current = paquetesByWrMap;

  // Refs actualizadas para usar dentro de los listeners de Univer
  const templateModeRef = useRef<SheetTemplateMode>(templateMode);
  templateModeRef.current = templateMode;

  const itemsRef = useRef<ItemCotejo[]>(items);
  itemsRef.current = items;

  const sheetRowsRef = useRef<SheetRow[]>(sheetRows);
  sheetRowsRef.current = sheetRows;

  const paquetesRef = useRef<Paquete[]>(paquetes);
  paquetesRef.current = paquetes;

  const operatorNameRef = useRef<string>(operatorName);
  operatorNameRef.current = operatorName;

  const activeHojaIdRef = useRef<string>(activeHojaId);
  activeHojaIdRef.current = activeHojaId;

  const extraCellsRef = useRef<Record<string, string>>(extraCells);
  extraCellsRef.current = extraCells;

  const persistExtraCellsRef = useRef(persistExtraCells);
  persistExtraCellsRef.current = persistExtraCells;

  const playScanFeedbackRef = useRef(playScanFeedback);
  playScanFeedbackRef.current = playScanFeedback;

  const offlineSyncRef = useRef(offlineSync);
  offlineSyncRef.current = offlineSync;

  // Inicializar instancia de Univer cuando cambia activeHojaId o templateMode
  useEffect(() => {
    const hostEl = hostRef.current;
    if (!hostEl || !activeHojaId) return;
    setSyncError(null);
    cotejoFastIndexRef.current = null;
    syncUniverStylePalette(false);

    const currentMode = templateModeRef.current;
    const isBlankMode = currentMode === 'BLANK';
    const isWrLookupMode = currentMode === 'WR_LOOKUP';
    const activeHeaders = isWrLookupMode ? WR_LOOKUP_HEADERS : COTEJO_HEADERS;

    const mountEl = document.createElement('div');
    mountEl.style.width = '100%';
    mountEl.style.height = '100%';
    hostEl.appendChild(mountEl);

    const initialCellData: Record<number, Record<number, any>> = {};

    if (!isBlankMode) {
      initialCellData[0] = {};
      activeHeaders.forEach((h, colIdx) => {
        initialCellData[0][colIdx] = {
          v: h,
          p: null,
          s: STYLE_HEADER
        };
      });

      const initialSigs: string[] = [];
      sheetRowsRef.current.forEach((row, idx) => {
        const r = idx + 1;
        const cells = isWrLookupMode ? buildLookupRowCells(row) : buildRowCells(row);
        initialSigs.push(computeRowSignature(cells));
        initialCellData[r] = {};
        cells.forEach((c, colIdx) => {
          initialCellData[r][colIdx] = c;
        });
      });
      rowSignaturesRef.current = initialSigs;
    } else {
      rowSignaturesRef.current = [];
    }

    Object.entries(extraCellsRef.current || {}).forEach(([key, val]) => {
      if (!val) return;
      const [colLetter, rowStr] = key.split('-');
      const colIdx = SPREADSHEET_COLUMNS.indexOf(colLetter as any);
      const rowNum = Number(rowStr);
      const minCol = isBlankMode ? 0 : 6;
      const minRow = isBlankMode ? 1 : 2;
      if (colIdx >= minCol && rowNum >= minRow) {
        const r = rowNum - 1;
        if (!initialCellData[r]) initialCellData[r] = {};
        if (String(val).startsWith('=')) {
          initialCellData[r][colIdx] = { f: String(val), p: null, s: STYLE_CELL_DEFAULT };
        } else {
          initialCellData[r][colIdx] = { v: String(val), p: null, s: STYLE_CELL_DEFAULT };
        }
      }
    });

    previousRowCountRef.current = sheetRowsRef.current.length;

    const { univer, univerAPI } = createUniver({
      darkMode: false,
      locale: LocaleType.ES_ES,
      locales: {
        [LocaleType.ES_ES]: mergeLocales(
          UniverPresetSheetsCoreEsES,
          UniverPresetSheetsFilterEsES,
          UniverPresetSheetsSortEsES,
          UniverPresetSheetsFindReplaceEsES,
          UniverPresetSheetsDataValidationEsES,
          UniverPresetSheetsConditionalFormattingEsES
        )
      },
      presets: [
        UniverSheetsCorePreset({
          container: mountEl,
          header: true,
          toolbar: true,
          formulaBar: true,
          footer: false,
          sheets: {
            allowArrowKeyWrapOnSheetBoundary: false
          }
        }),
        UniverSheetsFilterPreset(),
        UniverSheetsSortPreset(),
        UniverSheetsFindReplacePreset(),
        UniverSheetsDataValidationPreset({
          showEditOnDropdown: true,
          showSearchOnDropdown: true
        }),
        UniverSheetsConditionalFormattingPreset()
      ]
    });

    univerAPIRef.current = univerAPI;
    if (openFindRef) {
      openFindRef.current = () => {
        try {
          if (typeof univerAPI.executeCommand === 'function') {
            void univerAPI.executeCommand('ui.operation.open-find-dialog');
          }
        } catch {
          // ignore
        }
      };
    }
    // Preparar voces TTS desde el montaje de la hoja (sin emitir sonido hasta el primer gesto)
    soundEffects.primeAudio({ skipWarmupUtterance: true });
    syncUniverStylePalette(false);

    withProgrammaticValue(() => {
      withProgrammaticSelection(() => {
        univerAPI.createWorkbook({
          id: `workbook-${activeHojaId}`,
          name: docTitle || 'AMEX WR',
          appVersion: '0.21.0',
          locale: LocaleType.ES_ES,
          styles: {},
          sheetOrder: ['sheet-main'],
          sheets: {
            'sheet-main': {
              id: 'sheet-main',
              name: docTitle || 'Hoja 1',
              rowCount: Math.max(1000, sheetRowsRef.current.length + 200),
              columnCount: 26,
              defaultColumnWidth: 120,
              defaultRowHeight: 25,
              ...(isBlankMode
                ? {}
                : {
                    freeze: {
                      xSplit: 0,
                      ySplit: 1,
                      startRow: 1,
                      startColumn: 0
                    },
                    rowData: {
                      0: { h: 30 }
                    },
                    columnData: isWrLookupMode
                      ? {
                          0: { w: 185 }, // A: CODIGO WR
                          1: { w: 245 }, // B: NOMBRE CLIENTE
                          2: { w: 185 }, // C: TRACKING
                          3: { w: 115 }, // D: PESO (KG)
                          4: { w: 140 }, // E: UBICACIÓN
                          5: { w: 165 }  // F: ESTADO AMEX
                        }
                      : {
                          0: { w: 235 }, // A: NOMBRE
                          1: { w: 175 }, // B: CODIGO WAREHOUSE
                          2: { w: 120 }, // C: CODIGO TIB
                          3: { w: 185 }, // D: CODIGO ESCANEADO
                          4: { w: 145 }, // E: ESTADO
                          5: { w: 235 }  // F: NOMBRE ESCANEADO
                        }
                  }),
              cellData: initialCellData
            }
          }
        });

        // Posicionar cursor inicial en la primera celda de escaneo según la plantilla activa
        const initialRowZero = isBlankMode ? 0 : 1;
        const initialColZero = currentMode === 'COTEJO' ? 3 : 0;
        cursorCoordRef.current = { row: initialRowZero, col: initialColZero };
        isManualEditorOpenRef.current = false;
        liveScanBufferRef.current = '';
        isBufferEditingRef.current = false;
        liveBufferStartCoordRef.current = null;
        preBufferSnapshotRef.current = null;

        try {
          const initSheet = univerAPI.getActiveWorkbook()?.getActiveSheet();
          const initRange = initSheet?.getRange(initialRowZero, initialColZero, 1, 1);
          if (initRange) {
            if (typeof initSheet?.setActiveSelection === 'function') {
              initSheet.setActiveSelection(initRange);
            } else if (typeof initRange.activate === 'function') {
              initRange.activate();
            }
          }
        } catch {
          // ignore initial selection
        }
      });
    });

    // Helper: Confirmar de inmediato el buffer capturado en memoria RAM hacia la celda objetivo y avanzar el cursor síncronamente
    const commitBufferedCell = (
      direction: 'DOWN' | 'RIGHT' | 'UP' | 'LEFT' | 'NONE' = 'DOWN',
      source: 'MANUAL' | 'AUTO_BURST' | 'SPACE' = 'MANUAL'
    ) => {
      if (burstAutoCommitTimerRef.current) {
        clearTimeout(burstAutoCommitTimerRef.current);
        burstAutoCommitTimerRef.current = null;
      }
      if (previewRafRef.current) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }

      const rawTextClean = liveScanBufferRef.current.replace(/[\u0000-\u001F\u007F]+/g, '');
      const wasBufferEditing = isBufferEditingRef.current;
      const target = liveBufferStartCoordRef.current || { ...cursorCoordRef.current };
      const peakBurstStreak = peakBurstStreakRef.current;
      const rawText = isDesktopScanColumn(templateModeRef.current, target.col)
        ? rawTextClean.trim()
        : rawTextClean;
      liveScanBufferRef.current = '';
      isBufferEditingRef.current = false;
      liveBufferStartCoordRef.current = null;
      preBufferSnapshotRef.current = null;
      rapidKeyStreakRef.current = 0;
      peakBurstStreakRef.current = 0;

      if (!rawText && !wasBufferEditing) return;

      if (shouldArmDesktopPostBurstAbsorb(source, peakBurstStreak)) {
        lastAutoCommitAtRef.current = performance.now();
      } else {
        lastAutoCommitAtRef.current = 0;
      }

      const minZeroRow = templateModeRef.current === 'BLANK' ? 0 : 1;
      let nextRow = target.row;
      let nextCol = target.col;
      if (direction === 'DOWN') nextRow = target.row + 1;
      else if (direction === 'UP') nextRow = Math.max(minZeroRow, target.row - 1);
      else if (direction === 'RIGHT') nextCol = Math.min(25, target.col + 1);
      else if (direction === 'LEFT') nextCol = Math.max(0, target.col - 1);

      // 1. AVANCE SÍNCRONO DEL CURSOR EN 0.001ms (antes de escribir en Univer o red)
      // Si el segundo disparo de la pistola entra 10ms o 300ms después, ya apunta a la siguiente fila sin pisar la anterior
      cursorCoordRef.current = { row: nextRow, col: nextCol };

      const activeWorkbook = univerAPI.getActiveWorkbook();
      const worksheet = activeWorkbook?.getActiveSheet();
      if (!worksheet) return;

      // 2. Escribir valor completo en la celda objetivo (dispara SheetValueChanged síncrono con el código 100% íntegro)
      const cellRange = worksheet.getRange(target.row, target.col, 1, 1);
      isBufferedCommitActiveRef.current = true;
      bufferedCommitCoordRef.current = { row: target.row, col: target.col };
      try {
        if (rawText.startsWith('=')) {
          cellRange.setValues([[{ f: rawText, p: null, s: STYLE_CELL_DEFAULT }]]);
        } else {
          cellRange.setValues([[{ v: rawText, t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_DEFAULT }]]);
        }
      } finally {
        isBufferedCommitActiveRef.current = false;
        bufferedCommitCoordRef.current = null;
      }

      // 3. Mover selección visual en el lienzo UNA SOLA VEZ a la nueva coordenada del cursor
      if (direction !== 'NONE') {
        withProgrammaticSelection(() => {
          const targetRow = cursorCoordRef.current.row;
          const targetCol = cursorCoordRef.current.col;
          const nextRange = worksheet.getRange(targetRow, targetCol, 1, 1);
          if (typeof worksheet.setActiveSelection === 'function') {
            worksheet.setActiveSelection(nextRange);
          } else if (typeof nextRange?.activate === 'function') {
            nextRange.activate();
          }

          // Garantizar que la fila/columna activa siempre siga visible al bajar con pistola o teclado
          try {
            const visibleRange =
              typeof worksheet.getVisibleRange === 'function'
                ? worksheet.getVisibleRange()
                : null;
            const frozenRows = templateModeRef.current === 'BLANK' ? 0 : 1;
            const followTarget = computeFollowScrollTarget(
              targetRow,
              targetCol,
              visibleRange,
              frozenRows,
              0
            );
            if (followTarget && typeof worksheet.scrollToCell === 'function') {
              worksheet.scrollToCell(followTarget.row, followTarget.col);
            }
          } catch {
            // ignorar si el skeleton aún no está listo
          }

          const colLetter =
            SPREADSHEET_COLUMNS[targetCol] ||
            (templateModeRef.current === 'COTEJO' ? 'D' : 'A');
          const rowNum1Based = targetRow + 1;
          setActiveCell(prev => ({
            ...prev,
            col: colLetter,
            row: rowNum1Based
          }));
          setSelectionRange({
            startCol: colLetter,
            startRow: rowNum1Based,
            endCol: colLetter,
            endRow: rowNum1Based
          });
          broadcastActiveCell(colLetter, rowNum1Based);
        });
      }
    };

    const paintInlineCellPreview = () => {
      if (!isBufferEditingRef.current) return;
      const coord = liveBufferStartCoordRef.current || cursorCoordRef.current;
      const worksheet = univerAPI.getActiveWorkbook()?.getActiveSheet();
      if (!worksheet) return;
      withProgrammaticValue(() => {
        try {
          worksheet
            .getRange(coord.row, coord.col, 1, 1)
            .setValues([
              [{ v: liveScanBufferRef.current, t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_TYPING }]
            ]);
        } catch {
          // ignore if sheet is disposing
        }
      });
    };

    const schedulePreviewUpdate = () => {
      if (previewRafRef.current) return;
      previewRafRef.current = requestAnimationFrame(() => {
        previewRafRef.current = null;
        paintInlineCellPreview();
      });
    };

    const cancelInlineBufferAndRestore = () => {
      if (burstAutoCommitTimerRef.current) {
        clearTimeout(burstAutoCommitTimerRef.current);
        burstAutoCommitTimerRef.current = null;
      }
      if (previewRafRef.current) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      const snap = preBufferSnapshotRef.current;
      liveScanBufferRef.current = '';
      isBufferEditingRef.current = false;
      liveBufferStartCoordRef.current = null;
      preBufferSnapshotRef.current = null;
      rapidKeyStreakRef.current = 0;
      peakBurstStreakRef.current = 0;

      if (!snap) return;
      const worksheet = univerAPI.getActiveWorkbook()?.getActiveSheet();
      if (!worksheet) return;

      withProgrammaticValue(() => {
        try {
          const liveMode = templateModeRef.current;
          if (liveMode !== 'BLANK' && snap.row >= 1 && snap.col < 6) {
            const existingRow = sheetRowsRef.current[snap.row - 1];
            if (existingRow) {
              const cells =
                liveMode === 'WR_LOOKUP'
                  ? buildLookupRowCells(existingRow)
                  : buildRowCells(existingRow);
              worksheet.getRange(snap.row, snap.col, 1, 1).setValues([[cells[snap.col]]]);
              return;
            }
          }
          worksheet.getRange(snap.row, snap.col, 1, 1).setValues([
            [
              snap.isFormula
                ? { f: snap.text, p: null, s: STYLE_CELL_DEFAULT }
                : { v: snap.text, p: null, s: STYLE_CELL_DEFAULT }
            ]
          ]);
        } catch {
          // ignore restore error
        }
      });
    };

    // Auto-scroll progresivo al arrastrar selección, autorrelleno ("cuadrito") o mover celdas,
    // más soporte de rueda del mouse mientras se mantiene presionado el botón izquierdo
    const disposeDragAutoScroll = attachUniverDragAutoScroll({
      hostEl,
      hasFrozenHeaderRow: !isBlankMode,
      isTextEditorOpen: () => isManualEditorOpenRef.current
    });

    // Despertar AudioContext + SAPI5 en silencio al primer clic/toque en la hoja antes del primer pistoleo
    const handleHostPointerDown = () => {
      soundEffects.primeAudio();
    };
    hostEl.addEventListener('pointerdown', handleHostPointerDown, true);

    // Si el usuario hace clic fuera del lienzo de Univer (ej. botón Buscar, Extraer WRs o pestañas)
    // mientras estaba escribiendo en una celda, confirmar primero ese texto para que no quede sin guardar
    const handleWindowPointerDown = (e: PointerEvent) => {
      if (!isBufferEditingRef.current) return;
      const targetNode = e.target as Node | null;
      if (targetNode && hostEl.contains(targetNode)) return;
      commitBufferedCell('NONE');
    };
    window.addEventListener('pointerdown', handleWindowPointerDown, true);

    // Listener de doble clic para permitir edición manual nativa de Univer cuando el usuario hace doble clic en una celda
    const handleHostDblClick = () => {
      if (isBufferEditingRef.current) {
        commitBufferedCell('NONE');
      }
      isManualEditorOpenRef.current = true;
    };
    hostEl.addEventListener('dblclick', handleHostDblClick, true);

    // Interceptor en fase CAPTURE a nivel window: atrapa el 100% de los caracteres de la pistola en RAM (< 0.005ms)
    // evitando que Univer demore 30ms abriendo su pesado editor contenteditable y pierda las primeras letras
    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest?.('[contenteditable="true"]'))
        ) {
          return;
        }
      }
      if (document.querySelector('[role="dialog"], [data-u-comp="dialog"]')) {
        return;
      }

      // Si el usuario abrió manualmente el editor con doble clic, F2 o fórmula '='
      if (isManualEditorOpenRef.current) {
        if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
          isManualEditorOpenRef.current = false;
        }
        return;
      }

      if (e.key === 'F2') {
        isManualEditorOpenRef.current = true;
        return;
      }

      // Si empieza con '=' y el buffer está vacío, dejar que Univer abra su editor nativo de fórmulas (=SUM, etc.)
      if (liveScanBufferRef.current === '' && e.key === '=' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        isManualEditorOpenRef.current = true;
        return;
      }

      // Ignorar combinaciones con Ctrl / Cmd / Alt (Ctrl+C, Ctrl+V, Ctrl+Z, Ctrl+F pasan directo a Univer)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      // Absorber terminadores duplicados/rezagados (CR+LF, Enter+ArrowDown, Space+Enter o Enter tardío tras AUTO_BURST)
      // para evitar que Univer avance 1 fila extra dejando filas en blanco al pistolear en PC.
      const keyNow = performance.now();
      if (
        shouldAbsorbDesktopTrailingTerminator({
          key: e.key,
          isBufferEditing: isBufferEditingRef.current,
          lastBurstCommitAt: lastAutoCommitAtRef.current,
          nowMs: keyNow
        })
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }

      // A. Carácter imprimible (pistola lectora o teclado directo)
      if (e.key.length === 1) {
        // Si la pistola en PC envía Espacio como sufijo en una columna de escaneo tras una ráfaga,
        // confirmar una sola vez y bajar 1 fila (sin meter espacio ni esperar 180ms).
        if (
          e.key === ' ' &&
          isBufferEditingRef.current &&
          shouldDesktopCommitOnSpace({
            templateMode: templateModeRef.current,
            colIndex: (liveBufferStartCoordRef.current || cursorCoordRef.current).col,
            bufferText: liveScanBufferRef.current,
            peakBurstStreak: peakBurstStreakRef.current
          })
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          commitBufferedCell('DOWN', 'SPACE');
          return;
        }

        // Precalentar motor de audio/voz ANTES de cortar la propagación de teclado
        if (!isBufferEditingRef.current) {
          soundEffects.primeAudio();
        }
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const now = keyNow;
        const dt = now - lastKeyTimeRef.current;
        lastKeyTimeRef.current = now;

        if (!isBufferEditingRef.current) {
          const startCoord = { ...cursorCoordRef.current };
          liveBufferStartCoordRef.current = startCoord;
          isBufferEditingRef.current = true;
          rapidKeyStreakRef.current = 1;
          peakBurstStreakRef.current = 1;

          // Guardar snapshot de la celda para restaurarla si presiona Escape
          try {
            const ws = univerAPI.getActiveWorkbook()?.getActiveSheet();
            if (ws) {
              const prevRange = ws.getRange(startCoord.row, startCoord.col, 1, 1);
              const prevFormula = prevRange?.getFormula?.() || '';
              const prevDisp = prevRange?.getDisplayValues?.()?.[0]?.[0];
              const prevRaw = prevRange?.getValue?.();
              preBufferSnapshotRef.current = {
                row: startCoord.row,
                col: startCoord.col,
                text: prevFormula || extractCellDisplayText(prevRaw, prevDisp),
                isFormula: Boolean(prevFormula)
              };
            }
          } catch {
            preBufferSnapshotRef.current = null;
          }
        } else if (dt < DESKTOP_BURST_KEY_INTERVAL_MS) {
          rapidKeyStreakRef.current += 1;
          if (rapidKeyStreakRef.current > peakBurstStreakRef.current) {
            peakBurstStreakRef.current = rapidKeyStreakRef.current;
          }
        } else {
          rapidKeyStreakRef.current = 1;
        }

        liveScanBufferRef.current += e.key;
        schedulePreviewUpdate();

        // Si se detecta ráfaga de hardware (>= 5 teclas a < 70ms), activar auto-commit de respaldo (180ms)
        // por si la pistola no envía Enter al final; si envía Enter a los 2ms, Enter lo confirma en 0ms.
        // 180ms evita partir códigos largos en frío con pistolas USB/Bluetooth.
        if (burstAutoCommitTimerRef.current) {
          clearTimeout(burstAutoCommitTimerRef.current);
          burstAutoCommitTimerRef.current = null;
        }
        if (rapidKeyStreakRef.current >= DESKTOP_BURST_MIN_STREAK_FOR_AUTO_COMMIT) {
          burstAutoCommitTimerRef.current = setTimeout(() => {
            commitBufferedCell('DOWN', 'AUTO_BURST');
          }, DESKTOP_BURST_AUTO_COMMIT_DELAY_MS);
        }
        return;
      }

      // B. Teclas de control cuando hay edición activa en la celda seleccionada
      if (isBufferEditingRef.current) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (burstAutoCommitTimerRef.current) {
            clearTimeout(burstAutoCommitTimerRef.current);
            burstAutoCommitTimerRef.current = null;
          }
          rapidKeyStreakRef.current = 0;
          peakBurstStreakRef.current = 0;
          liveScanBufferRef.current = liveScanBufferRef.current.slice(0, -1);
          schedulePreviewUpdate();
          return;
        }

        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          cancelInlineBufferAndRestore();
          return;
        }

        if (e.key === 'Enter' || e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          commitBufferedCell('DOWN');
          return;
        }

        if (e.key === 'Tab' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          commitBufferedCell('RIGHT');
          return;
        }

        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          commitBufferedCell('UP');
          return;
        }

        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          commitBufferedCell('LEFT');
          return;
        }
      }
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);

    // Listener de selección
    const selectionDisp = univerAPI.addEvent(
      univerAPI.Event.SelectionChanged,
      (params: any) => {
        const selections = params?.selections;
        if (!selections || selections.length === 0) return;
        const sel = selections[0];
        const minRowAllowed = templateModeRef.current === 'BLANK' ? 1 : 2;
        const startColIdx = Math.max(0, Math.min(25, sel.startColumn ?? 0));
        const endColIdx = Math.max(0, Math.min(25, sel.endColumn ?? startColIdx));
        const startRowNum = Math.max(minRowAllowed, (sel.startRow ?? (minRowAllowed - 1)) + 1);
        const endRowNum = Math.max(minRowAllowed, (sel.endRow ?? sel.startRow ?? (minRowAllowed - 1)) + 1);

        // Si el usuario cambió de celda manualmente con el mouse y había edición activa en la celda anterior, guardarla
        if (programmaticSelectionDepthRef.current === 0) {
          if (isBufferEditingRef.current) {
            commitBufferedCell('NONE');
          }
          const nextRowZero = startRowNum - 1;
          if (
            nextRowZero !== cursorCoordRef.current.row ||
            startColIdx !== cursorCoordRef.current.col
          ) {
            lastAutoCommitAtRef.current = 0;
          }
          cursorCoordRef.current = {
            row: nextRowZero,
            col: startColIdx
          };
          isManualEditorOpenRef.current = false;
        }

        const defaultCol = templateModeRef.current === 'COTEJO' ? 'D' : 'A';
        const startCol = SPREADSHEET_COLUMNS[startColIdx] || defaultCol;
        const endCol = SPREADSHEET_COLUMNS[endColIdx] || startCol;

        setActiveCell(prev => ({
          ...prev,
          col: startCol,
          row: startRowNum
        }));
        setSelectionRange({
          startCol,
          startRow: startRowNum,
          endCol,
          endRow: endRowNum
        });
        broadcastActiveCell(startCol, startRowNum);
      }
    );

    // Listener de cambios de valor en celdas (edición directa, pegado Ctrl+V con rich text o texto plano, Delete, Ctrl+Z)
    const valueChangeDisp = univerAPI.addEvent(
      univerAPI.Event.SheetValueChanged,
      (params: any) => {
        if (programmaticValueDepthRef.current > 0) return;

        const effectedRanges: any[] = params?.effectedRanges || [];
        if (effectedRanges.length === 0) return;

        const activeWorkbook = univerAPI.getActiveWorkbook();
        const worksheet = activeWorkbook?.getActiveSheet();
        if (!worksheet) return;

        const liveMode = templateModeRef.current;

        // MODO 1: PLANTILLA EN BLANCO (100% libre desde Fila 1 y Columna A hasta Z)
        if (liveMode === 'BLANK') {
          const blankCoords = new Map<string, { r: number; c: number }>();

          for (const fRange of effectedRanges) {
            const startR = fRange.getRow();
            const startC = fRange.getColumn();
            const height = fRange.getHeight();
            const width = fRange.getWidth();
            for (let r = startR; r < startR + height; r++) {
              if (r < 0) continue;
              for (let c = startC; c < startC + width; c++) {
                if (c >= 0 && c < 26) {
                  blankCoords.set(`${r}-${c}`, { r, c });
                }
              }
            }
          }

          const rawMatrix = params?.payload?.params?.cellValue;
          if (rawMatrix && typeof rawMatrix === 'object') {
            for (const rKey of Object.keys(rawMatrix)) {
              const r = Number(rKey);
              if (isNaN(r) || r < 0) continue;
              const rowObj = rawMatrix[rKey];
              if (rowObj && typeof rowObj === 'object') {
                for (const cKey of Object.keys(rowObj)) {
                  const c = Number(cKey);
                  if (isNaN(c) || c < 0 || c >= 26) continue;
                  blankCoords.set(`${r}-${c}`, { r, c });
                }
              }
            }
          }

          if (blankCoords.size > 0) {
            const nextExtra = { ...extraCellsRef.current };
            for (const { r, c } of blankCoords.values()) {
              const colLetter = SPREADSHEET_COLUMNS[c];
              if (!colLetter) continue;
              const cellRange = worksheet.getRange(r, c, 1, 1);
              const formula = cellRange.getFormula?.() || '';
              const dispVal = cellRange.getDisplayValues?.()?.[0]?.[0];
              const rawVal = dispVal !== undefined && dispVal !== '' ? dispVal : cellRange.getValue?.();
              const finalStr = formula ? formula : cleanCellText(rawVal);
              const key = `${colLetter}-${r + 1}`;
              if (finalStr) {
                nextExtra[key] = finalStr;
              } else {
                delete nextExtra[key];
              }
            }
            isLocalExtraEditRef.current = true;
            extraCellsRef.current = nextExtra;
            setExtraCells(nextExtra);
            void persistExtraCellsRef.current(nextExtra);
          }
          return;
        }

        const touchedRowsInThisEvent = new Set<number>();
        const touchedColsInThisEvent = new Set<number>();
        let touchedHeaderRow = false;
        const touchedExtraCoords: Array<{ r: number; c: number }> = [];
        let maxTouchedRow = 0;

        for (const fRange of effectedRanges) {
          const startR = fRange.getRow();
          const startC = fRange.getColumn();
          const height = fRange.getHeight();
          const width = fRange.getWidth();

          for (let r = startR; r < startR + height; r++) {
            if (r === 0) {
              touchedHeaderRow = true;
              continue;
            }
            if (r > maxTouchedRow) maxTouchedRow = r;
            for (let c = startC; c < startC + width; c++) {
              touchedColsInThisEvent.add(c);
              if (c < 6) {
                touchedRowsInThisEvent.add(r);
              } else if (c < 26) {
                touchedExtraCoords.push({ r, c });
              }
            }
          }
        }

        // También inspeccionar directamente las llaves de payload.params.cellValue por si algún rango fue disperso
        const rawCellValueMatrix = params?.payload?.params?.cellValue;
        if (rawCellValueMatrix && typeof rawCellValueMatrix === 'object') {
          for (const rKey of Object.keys(rawCellValueMatrix)) {
            const r = Number(rKey);
            if (isNaN(r)) continue;
            if (r === 0) {
              touchedHeaderRow = true;
              continue;
            }
            if (r > maxTouchedRow) maxTouchedRow = r;
            const rowObj = rawCellValueMatrix[rKey];
            if (rowObj && typeof rowObj === 'object') {
              for (const cKey of Object.keys(rowObj)) {
                const c = Number(cKey);
                if (isNaN(c)) continue;
                touchedColsInThisEvent.add(c);
                if (c < 6) {
                  touchedRowsInThisEvent.add(r);
                } else if (c < 26) {
                  touchedExtraCoords.push({ r, c });
                }
              }
            }
          }
        }

        // Proteger la fila 1 de encabezados fijos según el modo activo
        if (touchedHeaderRow) {
          const headersToRestore = liveMode === 'WR_LOOKUP' ? WR_LOOKUP_HEADERS : COTEJO_HEADERS;
          withProgrammaticValue(() => {
            const headerRange = worksheet.getRange(0, 0, 1, 6);
            headerRange.setValues([
              headersToRestore.map(h => ({ v: h, p: null, s: STYLE_HEADER }))
            ]);
          });
        }

        // Persistir celdas libres en columnas G..Z
        if (touchedExtraCoords.length > 0) {
          const nextExtra = { ...extraCellsRef.current };
          for (const { r, c } of touchedExtraCoords) {
            const colLetter = SPREADSHEET_COLUMNS[c];
            if (!colLetter) continue;
            const cellRange = worksheet.getRange(r, c, 1, 1);
            const formula = cellRange.getFormula?.() || '';
            const dispVal = cellRange.getDisplayValues?.()?.[0]?.[0];
            const rawVal = dispVal !== undefined && dispVal !== '' ? dispVal : cellRange.getValue?.();
            const finalStr = formula ? formula : cleanCellText(rawVal);
            const key = `${colLetter}-${r + 1}`;
            if (finalStr) {
              nextExtra[key] = finalStr;
            } else {
              delete nextExtra[key];
            }
          }
          setExtraCells(nextExtra);
          void persistExtraCellsRef.current(nextExtra);
        }

        if (touchedRowsInThisEvent.size === 0) return;

        interface PendingRowDbOp {
          itemIdx: number;
          tempOrRealId: string;
          consignatario: string;
          codigoWr: string;
          casillero: string;
          tracking: string;
          pesoKg: number;
          posicionEstante: string;
          notas: string;
          estado: TipoEstadoItemCotejo;
          vecesEscaneado: number;
          escaneadoEn: string | null;
          escaneadoPor: string | null;
          orden: number;
          actualizadoEn: string;
        }

        const commitOptimisticAndEnqueueDb = (
          optimisticNextItems: ItemCotejo[],
          pendingDbOps: PendingRowDbOp[],
          currentHojaId: string
        ) => {
          if (pendingDbOps.length === 0) return;

          itemsRef.current = optimisticNextItems;
          setItems(optimisticNextItems);

          if (offlineSyncRef.current) {
            offlineSyncRef.current.enqueueRows(pendingDbOps, currentHojaId);
            return;
          }

          inFlightDbOpsRef.current += 1;
          setIsSyncingCloud(true);

          dbSyncQueueRef.current = dbSyncQueueRef.current
            .then(async () => {
              const upsertBatch: Array<Record<string, any>> = [];
              const newPayloads: Array<Record<string, any>> = [];

              for (const op of pendingDbOps) {
                const latestItemAtIdx = itemsRef.current[op.itemIdx];
                const resolvedId =
                  latestItemAtIdx && !latestItemAtIdx.id.startsWith('temp-')
                    ? latestItemAtIdx.id
                    : !op.tempOrRealId.startsWith('temp-')
                    ? op.tempOrRealId
                    : null;

                if (resolvedId) {
                  upsertBatch.push({
                    id: resolvedId,
                    hoja_id: currentHojaId,
                    consignatario: op.consignatario,
                    codigo_wr: op.codigoWr,
                    casillero: op.casillero,
                    tracking: op.tracking || null,
                    peso_kg: op.pesoKg || 0,
                    posicion_estante: op.posicionEstante || 'REC',
                    notas: op.notas || null,
                    estado: op.estado,
                    veces_escaneado: op.vecesEscaneado,
                    escaneado_en: op.escaneadoEn,
                    escaneado_por: op.escaneadoPor,
                    orden: op.orden,
                    actualizado_en: op.actualizadoEn
                  });
                } else {
                  newPayloads.push({
                    hoja_id: currentHojaId,
                    consignatario: op.consignatario,
                    codigo_wr: op.codigoWr,
                    casillero: op.casillero,
                    tracking: op.tracking || null,
                    peso_kg: op.pesoKg || 0,
                    posicion_estante: op.posicionEstante || 'REC',
                    notas: op.notas || null,
                    estado: op.estado,
                    veces_escaneado: op.vecesEscaneado,
                    escaneado_en: op.escaneadoEn,
                    escaneado_por: op.escaneadoPor,
                    orden: op.orden
                  });
                }
              }

              if (upsertBatch.length > 0) {
                const { error } = await supabase
                  .from('hojas_cotejo_items')
                  .upsert(upsertBatch, { onConflict: 'id' });
                if (error) throw error;
              }

              if (newPayloads.length > 0) {
                const { data: inserted, error } = await supabase
                  .from('hojas_cotejo_items')
                  .insert(newPayloads)
                  .select();
                if (error) throw error;

                if (inserted && inserted.length > 0) {
                  const insertedByOrder = new Map<number, any>();
                  for (const row of inserted) {
                    if (typeof row.orden === 'number') {
                      insertedByOrder.set(row.orden, row);
                    }
                  }

                  setItems(prev => {
                    const next = prev.map((it, idx) => {
                      const orderNum = it.orden || idx + 1;
                      const dbRow = insertedByOrder.get(orderNum);
                      if (dbRow && it.id.startsWith('temp-')) {
                        return {
                          ...it,
                          id: dbRow.id,
                          creadoEn: dbRow.creado_en || it.creadoEn,
                          actualizadoEn: dbRow.actualizado_en || it.actualizadoEn
                        };
                      }
                      return it;
                    });
                    itemsRef.current = next;
                    return next;
                  });
                }
              }
              setSyncError(null);
            })
            .catch(err => {
              console.error('[UniverAmexSheet] Error en cola de sincronización:', err);
              const rawMsg =
                err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
                  ? err.message
                  : String(err || 'Error desconocido al guardar');
              setSyncError(rawMsg.slice(0, 160));
            })
            .finally(() => {
              inFlightDbOpsRef.current = Math.max(0, inFlightDbOpsRef.current - 1);
              if (inFlightDbOpsRef.current === 0) {
                setIsSyncingCloud(false);
                if (pendingExternalSyncRef.current) {
                  pendingExternalSyncRef.current = false;
                  setCloudSyncDoneTick(t => t + 1);
                }
              }
            });
        };

        const activeBufferedCoord = isBufferedCommitActiveRef.current ? bufferedCommitCoordRef.current : null;
        const targetScanCol = liveMode === 'WR_LOOKUP' ? 0 : 3;

        // FAST-PATH O(1) para escaneo individual (Col D en COTEJO / Col A en WR_LOOKUP):
        // Evita leer las N×6 celdas de Univer en hojas de 500+ filas y dispara bip+voz en <1ms.
        const isSingleScanCellEdit =
          !touchedHeaderRow &&
          touchedExtraCoords.length === 0 &&
          touchedRowsInThisEvent.size === 1 &&
          touchedColsInThisEvent.size === 1 &&
          touchedColsInThisEvent.has(targetScanCol);

        if (isSingleScanCellEdit) {
          const [singleRow] = Array.from(touchedRowsInThisEvent);
          const itemIdx = singleRow - 1;
          const prevItemsSnapshot = itemsRef.current;
          const existing = prevItemsSnapshot[itemIdx];
          const currentHojaId = activeHojaIdRef.current;
          const currentOperator = operatorNameRef.current;
          const syncNowIso = new Date().toISOString();

          const singleRowRange = worksheet.getRange(singleRow, 0, 1, 6);
          const dispRow: any[] = singleRowRange.getDisplayValues?.()?.[0] || [];
          const rawRow: any[] = singleRowRange.getValues?.()?.[0] || [];

          const isDirectScanAtRow =
            activeBufferedCoord !== null &&
            activeBufferedCoord.row === singleRow &&
            activeBufferedCoord.col === targetScanCol;

          if (liveMode === 'WR_LOOKUP') {
            const rawA = extractCellDisplayText(rawRow[0], dispRow[0]);
            const prevWrClean = sanitizeScanInput(existing?.codigoWr);
            const currentAClean = sanitizeScanInput(rawA);
            const currentADigits = extractNormalizedDigits(currentAClean);
            const scanChangedInThisEvent = currentAClean !== prevWrClean;

            let dbPkg: Paquete | undefined;
            if (currentAClean) {
              const pkgMap = paquetesByWrMapRef.current;
              for (const key of getCodeLookupKeys(currentAClean)) {
                const found = pkgMap.get(key);
                if (found) {
                  dbPkg = found;
                  break;
                }
              }
            }

            const isFound = !!dbPkg;
            const resolvedWr = currentAClean
              ? dbPkg?.numeroReciboBodega?.toUpperCase() || currentAClean
              : '';
            const resolvedClient = (dbPkg?.nombreConsignatario || '').trim();
            const hasValidClient =
              !!resolvedClient &&
              resolvedClient !== '[NOMBRE]' &&
              resolvedClient !== 'CLIENTE AMEX' &&
              resolvedClient !== 'NO ASIGNADO';

            if (currentAClean && (scanChangedInThisEvent || isDirectScanAtRow)) {
              playScanFeedbackRef.current(isFound, hasValidClient, resolvedClient);
            }

            const displayClient = currentAClean
              ? isFound
                ? resolvedClient || 'CLIENTE AMEX'
                : 'NO ENCONTRADO EN BD'
              : '';
            const displayTracking = currentAClean ? (isFound ? (dbPkg?.tracking || '—').trim() : '—') : '';
            const displayPesoNum = currentAClean && isFound ? Number(dbPkg?.pesoKg || 0) : 0;
            const displayPesoStr = currentAClean ? (isFound ? String(displayPesoNum) : '—') : '';
            const displayUbicacion = currentAClean
              ? isFound
                ? dbPkg?.posicionEstante ||
                  (dbPkg?.anaquel && dbPkg?.piso ? `${dbPkg.anaquel}-${dbPkg.piso}` : dbPkg?.anaquel) ||
                  '—'
                : '—'
              : '';
            const displayEstadoAmex = currentAClean
              ? isFound
                ? formatEstadoAmexLabel(dbPkg?.estadoAmex, dbPkg?.ubicacionActual)
                : 'NO REGISTRADO'
              : '';
            const rowEstado: TipoEstadoItemCotejo = currentAClean
              ? isFound
                ? 'ESCANEADO'
                : 'NO_LISTADO'
              : 'PENDIENTE';
            const displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | '' = currentAClean
              ? isFound
                ? 'ENCONTRADO'
                : 'NO ENCONTRADO'
              : '';

            const nextCells = buildLookupRowCells({
              codigoWarehouse: resolvedWr,
              nombre: displayClient,
              codigoTib: displayTracking,
              pesoKg: displayPesoStr,
              ubicacion: displayUbicacion,
              estadoAmexLabel: displayEstadoAmex,
              estado: displayEstado
            });

            withProgrammaticValue(() => {
              worksheet.getRange(singleRow, 0, 1, 6).setValues([nextCells]);
              rowSignaturesRef.current[itemIdx] = computeRowSignature(nextCells);
              previousRowCountRef.current = Math.max(previousRowCountRef.current, itemIdx + 1);

              if (!isBufferedCommitActiveRef.current && resolvedWr) {
                withProgrammaticSelection(() => {
                  const nextZeroRow = Math.max(cursorCoordRef.current.row, singleRow + 1);
                  cursorCoordRef.current = { row: nextZeroRow, col: 0 };
                  const nextRange = worksheet.getRange(nextZeroRow, 0, 1, 1);
                  if (typeof worksheet.setActiveSelection === 'function') {
                    worksheet.setActiveSelection(nextRange);
                  } else if (typeof nextRange?.activate === 'function') {
                    nextRange.activate();
                  }
                });
              }
            });

            const nextPosicion = displayUbicacion && displayUbicacion !== '—' ? displayUbicacion : 'REC';
            const nextCasillero = currentAClean ? currentADigits || extractLast6Digits(resolvedWr) : '';
            const optimisticNextItems = [...prevItemsSnapshot];
            const pendingDbOps: PendingRowDbOp[] = [];

            if (existing) {
              const changed =
                (existing.consignatario || '') !== displayClient ||
                (existing.codigoWr || '') !== resolvedWr ||
                (existing.casillero || '') !== nextCasillero ||
                (existing.tracking || '') !== displayTracking ||
                Number(existing.pesoKg || 0) !== displayPesoNum ||
                (existing.posicionEstante || 'REC') !== nextPosicion ||
                (existing.notas || '') !== displayEstadoAmex ||
                existing.estado !== rowEstado;

              if (changed) {
                const nextVeces = scanChangedInThisEvent
                  ? resolvedWr
                    ? (existing.vecesEscaneado || 0) + 1
                    : 0
                  : existing.vecesEscaneado || 0;
                const nextEscaneadoEn = scanChangedInThisEvent
                  ? resolvedWr
                    ? syncNowIso
                    : null
                  : existing.escaneadoEn || null;
                const nextEscaneadoPor = scanChangedInThisEvent
                  ? resolvedWr
                    ? currentOperator
                    : null
                  : existing.escaneadoPor || null;
                const rowOrder = existing.orden || itemIdx + 1;

                optimisticNextItems[itemIdx] = {
                  ...existing,
                  consignatario: displayClient,
                  codigoWr: resolvedWr,
                  casillero: nextCasillero,
                  tracking: displayTracking,
                  pesoKg: displayPesoNum,
                  posicionEstante: nextPosicion,
                  notas: displayEstadoAmex,
                  estado: rowEstado,
                  vecesEscaneado: nextVeces,
                  escaneadoEn: nextEscaneadoEn || undefined,
                  escaneadoPor: nextEscaneadoPor || undefined,
                  orden: rowOrder,
                  actualizadoEn: syncNowIso
                };

                pendingDbOps.push({
                  itemIdx,
                  tempOrRealId: existing.id,
                  consignatario: displayClient,
                  codigoWr: resolvedWr,
                  casillero: nextCasillero,
                  tracking: displayTracking,
                  pesoKg: displayPesoNum,
                  posicionEstante: nextPosicion,
                  notas: displayEstadoAmex,
                  estado: rowEstado,
                  vecesEscaneado: nextVeces,
                  escaneadoEn: nextEscaneadoEn,
                  escaneadoPor: nextEscaneadoPor,
                  orden: rowOrder,
                  actualizadoEn: syncNowIso
                });
              }
            } else if (resolvedWr) {
              const baseMaxOrder = getMaxItemOrder(prevItemsSnapshot);
              let orderOffset = 0;
              for (let gapIdx = prevItemsSnapshot.length; gapIdx < itemIdx; gapIdx++) {
                orderOffset += 1;
                const gapOrder = baseMaxOrder + orderOffset;
                const gapId = `temp-row-${gapOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                optimisticNextItems[gapIdx] = {
                  id: gapId,
                  hojaId: currentHojaId,
                  consignatario: '',
                  codigoWr: '',
                  casillero: '',
                  tracking: '',
                  pesoKg: 0,
                  posicionEstante: 'REC',
                  notas: '',
                  estado: 'PENDIENTE',
                  vecesEscaneado: 0,
                  orden: gapOrder,
                  creadoEn: syncNowIso,
                  actualizadoEn: syncNowIso
                };
                pendingDbOps.push({
                  itemIdx: gapIdx,
                  tempOrRealId: gapId,
                  consignatario: '',
                  codigoWr: '',
                  casillero: '',
                  tracking: '',
                  pesoKg: 0,
                  posicionEstante: 'REC',
                  notas: '',
                  estado: 'PENDIENTE',
                  vecesEscaneado: 0,
                  escaneadoEn: null,
                  escaneadoPor: null,
                  orden: gapOrder,
                  actualizadoEn: syncNowIso
                });
              }

              const rowOrder = baseMaxOrder + orderOffset + 1;
              const tempId = `temp-row-${rowOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              optimisticNextItems[itemIdx] = {
                id: tempId,
                hojaId: currentHojaId,
                consignatario: displayClient,
                codigoWr: resolvedWr,
                casillero: nextCasillero,
                tracking: displayTracking,
                pesoKg: displayPesoNum,
                posicionEstante: nextPosicion,
                notas: displayEstadoAmex,
                estado: rowEstado,
                vecesEscaneado: 1,
                escaneadoEn: syncNowIso,
                escaneadoPor: currentOperator,
                orden: rowOrder,
                creadoEn: syncNowIso,
                actualizadoEn: syncNowIso
              };
              pendingDbOps.push({
                itemIdx,
                tempOrRealId: tempId,
                consignatario: displayClient,
                codigoWr: resolvedWr,
                casillero: nextCasillero,
                tracking: displayTracking,
                pesoKg: displayPesoNum,
                posicionEstante: nextPosicion,
                notas: displayEstadoAmex,
                estado: rowEstado,
                vecesEscaneado: 1,
                escaneadoEn: syncNowIso,
                escaneadoPor: currentOperator,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              });
            }

            commitOptimisticAndEnqueueDb(optimisticNextItems, pendingDbOps, currentHojaId);
            return;
          }

          // FAST-PATH O(1) para MODO COTEJO (Columna D)
          const rawD = extractCellDisplayText(rawRow[3], dispRow[3]);
          const prevTrackingClean = sanitizeScanInput(existing?.tracking);
          const currentDClean = sanitizeScanInput(rawD);
          const scanChangedInThisEvent = currentDClean !== prevTrackingClean;

          let fastIndex = cotejoFastIndexRef.current;
          if (!fastIndex || fastIndex.sourceItems !== prevItemsSnapshot) {
            fastIndex = buildCotejoFastIndex(prevItemsSnapshot);
            cotejoFastIndexRef.current = fastIndex;
          }

          let tracking = '';
          let estado: TipoEstadoItemCotejo = 'PENDIENTE';
          let displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | '' = '';
          let notas = '';

          if (rawD) {
            const match = matchCodeInCotejoFastIndex(fastIndex, rawD);
            tracking = match.cleanCode;
            estado = match.isMatch ? 'ESCANEADO' : 'NO_LISTADO';
            displayEstado = match.isMatch ? 'ENCONTRADO' : 'NO ENCONTRADO';
            notas = match.isMatch ? match.resolvedName : 'NO ASIGNADO';

            // Disparar bip + voz INMEDIATAMENTE en <1ms (antes de pintar Univer o encolar DB)
            if (scanChangedInThisEvent || isDirectScanAtRow) {
              playScanFeedbackRef.current(match.isMatch, match.hasValidName, match.clientName);
            }
          }

          const consignatario = existing ? existing.consignatario || '' : extractCellDisplayText(rawRow[0], dispRow[0]);
          const codigoWr = existing ? existing.codigoWr || '' : extractCellDisplayText(rawRow[1], dispRow[1]);
          const casillero =
            extractLast6Digits(codigoWr) ||
            (codigoWr ? '' : existing ? existing.casillero || '' : extractCellDisplayText(rawRow[2], dispRow[2]));

          const optimisticNextItems = [...prevItemsSnapshot];
          const pendingDbOps: PendingRowDbOp[] = [];

          if (existing) {
            const changed =
              (existing.consignatario || '') !== consignatario ||
              (existing.codigoWr || '') !== codigoWr ||
              (existing.casillero || '') !== casillero ||
              (existing.tracking || '') !== tracking ||
              (existing.notas || '') !== notas ||
              existing.estado !== estado;

            if (changed) {
              const nextVeces = scanChangedInThisEvent
                ? tracking
                  ? (existing.vecesEscaneado || 0) + 1
                  : 0
                : existing.vecesEscaneado || 0;
              const nextEscaneadoEn = scanChangedInThisEvent
                ? tracking
                  ? syncNowIso
                  : null
                : existing.escaneadoEn || null;
              const nextEscaneadoPor = scanChangedInThisEvent
                ? tracking
                  ? currentOperator
                  : null
                : existing.escaneadoPor || null;
              const rowOrder = existing.orden || itemIdx + 1;

              optimisticNextItems[itemIdx] = {
                ...existing,
                consignatario,
                codigoWr,
                casillero,
                tracking,
                notas,
                estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn || undefined,
                escaneadoPor: nextEscaneadoPor || undefined,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              };

              pendingDbOps.push({
                itemIdx,
                tempOrRealId: existing.id,
                consignatario,
                codigoWr,
                casillero,
                tracking,
                pesoKg: existing.pesoKg || 0,
                posicionEstante: existing.posicionEstante || 'REC',
                notas,
                estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn,
                escaneadoPor: nextEscaneadoPor,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              });
            }
          } else if (consignatario || codigoWr || tracking || notas) {
            const baseMaxOrder = getMaxItemOrder(prevItemsSnapshot);
            let orderOffset = 0;
            for (let gapIdx = prevItemsSnapshot.length; gapIdx < itemIdx; gapIdx++) {
              orderOffset += 1;
              const gapOrder = baseMaxOrder + orderOffset;
              const gapId = `temp-row-${gapOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              optimisticNextItems[gapIdx] = {
                id: gapId,
                hojaId: currentHojaId,
                consignatario: '',
                codigoWr: '',
                casillero: '',
                tracking: '',
                pesoKg: 0,
                posicionEstante: 'REC',
                notas: '',
                estado: 'PENDIENTE',
                vecesEscaneado: 0,
                orden: gapOrder,
                creadoEn: syncNowIso,
                actualizadoEn: syncNowIso
              };
              pendingDbOps.push({
                itemIdx: gapIdx,
                tempOrRealId: gapId,
                consignatario: '',
                codigoWr: '',
                casillero: '',
                tracking: '',
                pesoKg: 0,
                posicionEstante: 'REC',
                notas: '',
                estado: 'PENDIENTE',
                vecesEscaneado: 0,
                escaneadoEn: null,
                escaneadoPor: null,
                orden: gapOrder,
                actualizadoEn: syncNowIso
              });
            }

            const rowOrder = baseMaxOrder + orderOffset + 1;
            const tempId = `temp-row-${rowOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            optimisticNextItems[itemIdx] = {
              id: tempId,
              hojaId: currentHojaId,
              consignatario,
              codigoWr,
              casillero,
              tracking,
              pesoKg: 0,
              posicionEstante: 'REC',
              notas,
              estado,
              vecesEscaneado: tracking ? 1 : 0,
              escaneadoEn: tracking ? syncNowIso : undefined,
              escaneadoPor: tracking ? currentOperator : undefined,
              orden: rowOrder,
              creadoEn: syncNowIso,
              actualizadoEn: syncNowIso
            };
            pendingDbOps.push({
              itemIdx,
              tempOrRealId: tempId,
              consignatario,
              codigoWr,
              casillero,
              tracking,
              pesoKg: 0,
              posicionEstante: 'REC',
              notas,
              estado,
              vecesEscaneado: tracking ? 1 : 0,
              escaneadoEn: tracking ? syncNowIso : null,
              escaneadoPor: tracking ? currentOperator : null,
              orden: rowOrder,
              actualizadoEn: syncNowIso
            });
          }

          // Actualizar índice O(1) de códigos escaneados y pintar solo la fila escaneada + filas del manifiesto afectadas
          const { affectedManifestIndices, isManifestRowFound } = applySingleScanToCotejoFastIndex(
            fastIndex,
            existing?.tracking,
            tracking,
            optimisticNextItems
          );

          withProgrammaticValue(() => {
            const scannedCells = buildRowCells({
              nombre: consignatario,
              codigoWarehouse: codigoWr,
              codigoTib: casillero,
              codigoEscaneado: tracking,
              estado: displayEstado,
              nombreEscaneado: notas,
              isManifestFound: isManifestRowFound(itemIdx)
            });
            worksheet.getRange(singleRow, 0, 1, 6).setValues([scannedCells]);
            rowSignaturesRef.current[itemIdx] = computeRowSignature(scannedCells);

            for (const mIdx of affectedManifestIndices) {
              if (mIdx === itemIdx) continue;
              const mItem = optimisticNextItems[mIdx];
              if (!mItem) continue;
              const mTracking = (mItem.tracking || '').trim();
              const mDisplayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | '' = mTracking
                ? mItem.estado === 'ESCANEADO'
                  ? 'ENCONTRADO'
                  : 'NO ENCONTRADO'
                : '';
              const mCells = buildRowCells({
                nombre: mItem.consignatario || '',
                codigoWarehouse: mItem.codigoWr || '',
                codigoTib: extractLast6Digits(mItem.codigoWr) || mItem.casillero || '',
                codigoEscaneado: mTracking,
                estado: mDisplayEstado,
                nombreEscaneado: mItem.notas || '',
                isManifestFound: isManifestRowFound(mIdx)
              });
              const mSig = computeRowSignature(mCells);
              if (rowSignaturesRef.current[mIdx] !== mSig) {
                worksheet.getRange(mIdx + 1, 0, 1, 6).setValues([mCells]);
                rowSignaturesRef.current[mIdx] = mSig;
              }
            }

            previousRowCountRef.current = Math.max(previousRowCountRef.current, optimisticNextItems.length);

            if (!isBufferedCommitActiveRef.current && tracking) {
              withProgrammaticSelection(() => {
                const nextZeroRow = Math.max(cursorCoordRef.current.row, singleRow + 1);
                cursorCoordRef.current = { row: nextZeroRow, col: 3 };
                const nextRange = worksheet.getRange(nextZeroRow, 3, 1, 1);
                if (typeof worksheet.setActiveSelection === 'function') {
                  worksheet.setActiveSelection(nextRange);
                } else if (typeof nextRange?.activate === 'function') {
                  nextRange.activate();
                }
              });
            }
          });

          commitOptimisticAndEnqueueDb(optimisticNextItems, pendingDbOps, currentHojaId);
          return;
        }

        // Reconciliación completa (ediciones multi-celda, pegados Ctrl+V, cambios en Col A/B/C/E/F)
        cotejoFastIndexRef.current = null;
        // Leer la región activa de filas soportando tanto cell.v como texto enriquecido cell.p pegado desde Excel/Sheets
        const totalRowsToInspect = Math.max(itemsRef.current.length, maxTouchedRow);
        if (totalRowsToInspect <= 0) return;

        const fullRange = worksheet.getRange(1, 0, totalRowsToInspect, 6);
        const displayGrid: any[][] = fullRange.getDisplayValues?.() || [];
        const rawGrid: any[][] = fullRange.getValues?.() || [];

        const gridRows: Array<{
          r: number;
          itemIdx: number;
          rawA: string;
          rawB: string;
          rawC: string;
          rawD: string;
          rawE: string;
          rawF: string;
        }> = [];

        for (let i = 0; i < totalRowsToInspect; i++) {
          const vRow = rawGrid[i] || [];
          const dRow = displayGrid[i] || [];
          gridRows.push({
            r: i + 1,
            itemIdx: i,
            rawA: extractCellDisplayText(vRow[0], dRow[0]),
            rawB: extractCellDisplayText(vRow[1], dRow[1]),
            rawC: extractCellDisplayText(vRow[2], dRow[2]),
            rawD: extractCellDisplayText(vRow[3], dRow[3]),
            rawE: extractCellDisplayText(vRow[4], dRow[4]),
            rawF: extractCellDisplayText(vRow[5], dRow[5])
          });
        }

        let feedbackPlayed = false;
        const reconciledCellsMatrix: any[][] = [];

        interface ReconciledRowData {
          itemIdx: number;
          consignatario: string;
          codigoWr: string;
          casillero: string;
          tracking: string;
          pesoKg: number;
          posicionEstante: string;
          estado: TipoEstadoItemCotejo;
          displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | '';
          notas: string;
          isManifestFound: boolean;
          scanChangedInThisEvent: boolean;
        }

        const reconciledRows: ReconciledRowData[] = [];

        // MODO 3: ESCÁNER WR CONSULTA BD (escribe en Columna A y rellena B..F con datos de paquetes en O(1))
        if (liveMode === 'WR_LOOKUP') {
          const pkgMap = paquetesByWrMapRef.current;

          for (let i = 0; i < gridRows.length; i++) {
            const gr = gridRows[i];
            const existingItem = itemsRef.current[i];

            const prevWrClean = sanitizeScanInput(existingItem?.codigoWr);
            const currentAClean = sanitizeScanInput(gr.rawA);
            const currentADigits = extractNormalizedDigits(currentAClean);

            const isDirectScanAtRow =
              activeBufferedCoord !== null &&
              activeBufferedCoord.row === gr.r &&
              activeBufferedCoord.col === 0;
            const scanChangedInThisEvent =
              touchedRowsInThisEvent.has(gr.r) &&
              touchedColsInThisEvent.has(0) &&
              currentAClean !== prevWrClean;

            if (currentAClean) {
              let dbPkg: Paquete | undefined;
              for (const key of getCodeLookupKeys(currentAClean)) {
                const found = pkgMap.get(key);
                if (found) {
                  dbPkg = found;
                  break;
                }
              }

              const isFound = !!dbPkg;
              const resolvedWr = dbPkg?.numeroReciboBodega?.toUpperCase() || currentAClean;
              const resolvedClient = (dbPkg?.nombreConsignatario || '').trim();
              const hasValidClient =
                !!resolvedClient &&
                resolvedClient !== '[NOMBRE]' &&
                resolvedClient !== 'CLIENTE AMEX' &&
                resolvedClient !== 'NO ASIGNADO';

              if ((scanChangedInThisEvent || isDirectScanAtRow) && !feedbackPlayed) {
                feedbackPlayed = true;
                playScanFeedbackRef.current(isFound, hasValidClient, resolvedClient);
              }

              const displayClient = isFound ? (resolvedClient || 'CLIENTE AMEX') : 'NO ENCONTRADO EN BD';
              const displayTracking = isFound ? (dbPkg?.tracking || '—').trim() : '—';
              const displayPesoNum = isFound ? Number(dbPkg?.pesoKg || 0) : 0;
              const displayPesoStr = isFound ? String(displayPesoNum) : '—';
              const displayUbicacion = isFound
                ? dbPkg?.posicionEstante ||
                  (dbPkg?.anaquel && dbPkg?.piso ? `${dbPkg.anaquel}-${dbPkg.piso}` : dbPkg?.anaquel) ||
                  '—'
                : '—';
              const displayEstadoAmex = isFound
                ? formatEstadoAmexLabel(dbPkg?.estadoAmex, dbPkg?.ubicacionActual)
                : 'NO REGISTRADO';
              const rowEstado: TipoEstadoItemCotejo = isFound ? 'ESCANEADO' : 'NO_LISTADO';
              const displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' = isFound ? 'ENCONTRADO' : 'NO ENCONTRADO';

              reconciledRows.push({
                itemIdx: i,
                consignatario: displayClient,
                codigoWr: resolvedWr,
                casillero: currentADigits || extractLast6Digits(resolvedWr),
                tracking: displayTracking,
                pesoKg: displayPesoNum,
                posicionEstante: displayUbicacion === '—' ? 'REC' : displayUbicacion,
                estado: rowEstado,
                displayEstado,
                notas: displayEstadoAmex,
                isManifestFound: isFound,
                scanChangedInThisEvent
              });

              reconciledCellsMatrix.push(
                buildLookupRowCells({
                  codigoWarehouse: resolvedWr,
                  nombre: displayClient,
                  codigoTib: displayTracking,
                  pesoKg: displayPesoStr,
                  ubicacion: displayUbicacion,
                  estadoAmexLabel: displayEstadoAmex,
                  estado: displayEstado
                })
              );
            } else {
              reconciledRows.push({
                itemIdx: i,
                consignatario: '',
                codigoWr: '',
                casillero: '',
                tracking: '',
                pesoKg: 0,
                posicionEstante: 'REC',
                estado: 'PENDIENTE',
                displayEstado: '',
                notas: '',
                isManifestFound: false,
                scanChangedInThisEvent
              });

              reconciledCellsMatrix.push(
                buildLookupRowCells({
                  codigoWarehouse: '',
                  nombre: '',
                  codigoTib: '',
                  pesoKg: '',
                  ubicacion: '',
                  estadoAmexLabel: '',
                  estado: ''
                })
              );
            }
          }
        } else {
          // MODO 2: HOJA DE COTEJO (Compara Columna D contra Columnas B/C y nombre de Columna A en O(1))
          let runningGroupName = '';
          interface ManifestEntry {
            itemIdx: number;
            effectiveConsignee: string;
            rawConsignee: string;
            wrTokens: string[];
            tibClean: string;
            lookupKeys: string[];
          }
          const liveManifest: ManifestEntry[] = [];
          const manifestLookupMap = new Map<string, ManifestEntry>();

          for (const gr of gridRows) {
            const rawConsignee = gr.rawA;
            const wrTokens = splitManifestCodes(gr.rawB);
            const hasWr = wrTokens.length > 0;
            const tibClean = extractLast6Digits(gr.rawB) || sanitizeScanInput(gr.rawC);

            if (rawConsignee && rawConsignee !== '[NOMBRE]') {
              runningGroupName = rawConsignee;
            } else if (!hasWr && !rawConsignee) {
              runningGroupName = '';
            }

            const effectiveConsignee =
              rawConsignee && rawConsignee !== '[NOMBRE]'
                ? rawConsignee
                : hasWr
                ? runningGroupName
                : '';

            const entryKeys = new Set<string>();
            for (const token of wrTokens) {
              for (const key of getCodeLookupKeys(token)) {
                entryKeys.add(key);
              }
            }
            if (tibClean) {
              for (const key of getCodeLookupKeys(tibClean)) {
                entryKeys.add(key);
              }
            }

            const lookupKeys = Array.from(entryKeys);
            const entry: ManifestEntry = {
              itemIdx: gr.itemIdx,
              effectiveConsignee,
              rawConsignee,
              wrTokens,
              tibClean,
              lookupKeys
            };
            liveManifest.push(entry);

            for (const key of lookupKeys) {
              if (!manifestLookupMap.has(key)) {
                manifestLookupMap.set(key, entry);
              }
            }
          }

          const allLiveScannedCodes = new Set<string>();
          for (const gr of gridRows) {
            if (gr.rawD) {
              for (const key of getCodeLookupKeys(gr.rawD)) {
                allLiveScannedCodes.add(key);
              }
            }
          }

          const matchAgainstLiveSheet = (scanText: string) => {
            const cleanCode = sanitizeScanInput(scanText);
            const cleanDigits = extractNormalizedDigits(cleanCode);
            const scanKeys = getCodeLookupKeys(cleanCode);

            let manifestEntry: ManifestEntry | undefined;
            for (const key of scanKeys) {
              const found = manifestLookupMap.get(key);
              if (found) {
                manifestEntry = found;
                break;
              }
            }

            const isMatch = !!manifestEntry;
            const clientName = manifestEntry?.effectiveConsignee?.trim() || '';

            const hasValidName =
              !!clientName &&
              clientName !== '[NOMBRE]' &&
              clientName !== 'CLIENTE AMEX' &&
              clientName !== 'NO ASIGNADO';

            return {
              cleanCode,
              cleanDigits,
              isMatch,
              clientName,
              hasValidName,
              resolvedName: hasValidName ? clientName : isMatch ? 'CLIENTE AMEX' : 'NO ASIGNADO'
            };
          };

          for (let i = 0; i < gridRows.length; i++) {
            const gr = gridRows[i];
            const mf = liveManifest[i];
            const existingItem = itemsRef.current[i];

            const consignatario = mf.rawConsignee || gr.rawA;
            const codigoWr = gr.rawB;
            const casillero = extractLast6Digits(codigoWr) || (codigoWr ? '' : gr.rawC);

            const isManifestFound =
              mf.lookupKeys.length > 0 && mf.lookupKeys.some(k => allLiveScannedCodes.has(k));

            let tracking = '';
            let estado: TipoEstadoItemCotejo = 'PENDIENTE';
            let displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | '' = '';
            let notas = '';

            const prevTrackingClean = sanitizeScanInput(existingItem?.tracking);
            const currentDClean = sanitizeScanInput(gr.rawD);
            const isDirectScanAtRow =
              activeBufferedCoord !== null &&
              activeBufferedCoord.row === gr.r &&
              activeBufferedCoord.col === 3;
            const scanChangedInThisEvent =
              touchedRowsInThisEvent.has(gr.r) &&
              touchedColsInThisEvent.has(3) &&
              currentDClean !== prevTrackingClean;

            if (gr.rawD) {
              const match = matchAgainstLiveSheet(gr.rawD);
              tracking = match.cleanCode;
              estado = match.isMatch ? 'ESCANEADO' : 'NO_LISTADO';
              displayEstado = match.isMatch ? 'ENCONTRADO' : 'NO ENCONTRADO';
              notas = match.isMatch ? match.resolvedName : 'NO ASIGNADO';

              if ((scanChangedInThisEvent || isDirectScanAtRow) && !feedbackPlayed) {
                feedbackPlayed = true;
                playScanFeedbackRef.current(
                  match.isMatch,
                  match.hasValidName,
                  match.clientName
                );
              }
            }

            reconciledRows.push({
              itemIdx: i,
              consignatario,
              codigoWr,
              casillero,
              tracking,
              pesoKg: existingItem?.pesoKg || 0,
              posicionEstante: existingItem?.posicionEstante || 'REC',
              estado,
              displayEstado,
              notas,
              isManifestFound,
              scanChangedInThisEvent
            });

            reconciledCellsMatrix.push(
              buildRowCells({
                nombre: consignatario,
                codigoWarehouse: codigoWr,
                codigoTib: casillero,
                codigoEscaneado: tracking,
                estado: displayEstado,
                nombreEscaneado: notas,
                isManifestFound
              })
            );
          }
        }

        // Pintar selectivamente solo las filas que cambiaron (diffing O(1) para fluidez instantánea)
        withProgrammaticValue(() => {
          const prevSigs = rowSignaturesRef.current;
          const nextSigs: string[] = new Array(reconciledCellsMatrix.length);
          const changedRowIndices: number[] = [];

          for (let i = 0; i < reconciledCellsMatrix.length; i++) {
            const sig = computeRowSignature(reconciledCellsMatrix[i]);
            nextSigs[i] = sig;
            if (prevSigs[i] !== sig || touchedRowsInThisEvent.has(i + 1)) {
              changedRowIndices.push(i);
            }
          }

          if (changedRowIndices.length > 0) {
            if (changedRowIndices.length <= 6) {
              for (const rowIdx of changedRowIndices) {
                worksheet.getRange(rowIdx + 1, 0, 1, 6).setValues([reconciledCellsMatrix[rowIdx]]);
              }
            } else {
              const minIdx = changedRowIndices[0];
              const maxIdx = changedRowIndices[changedRowIndices.length - 1];
              const sliceLen = maxIdx - minIdx + 1;
              worksheet
                .getRange(minIdx + 1, 0, sliceLen, 6)
                .setValues(reconciledCellsMatrix.slice(minIdx, maxIdx + 1));
            }
          }

          rowSignaturesRef.current = nextSigs;
          previousRowCountRef.current = reconciledCellsMatrix.length;

          // Auto-avance solo cuando la edición vino directo del editor nativo de Univer (commitBufferedCell ya avanza 1 vez)
          if (
            !isBufferedCommitActiveRef.current &&
            touchedColsInThisEvent.size === 1 &&
            touchedColsInThisEvent.has(targetScanCol) &&
            touchedRowsInThisEvent.size === 1
          ) {
            const [singleTouchedRow] = Array.from(touchedRowsInThisEvent);
            const recRow = reconciledRows[singleTouchedRow - 1];
            const hasScanText = liveMode === 'WR_LOOKUP' ? !!recRow?.codigoWr : !!recRow?.tracking;
            if (hasScanText) {
              withProgrammaticSelection(() => {
                const nextZeroRow = Math.max(cursorCoordRef.current.row, singleTouchedRow + 1);
                cursorCoordRef.current = { row: nextZeroRow, col: targetScanCol };
                const nextRange = worksheet.getRange(nextZeroRow, targetScanCol, 1, 1);
                if (typeof worksheet.setActiveSelection === 'function') {
                  worksheet.setActiveSelection(nextRange);
                } else if (typeof nextRange?.activate === 'function') {
                  nextRange.activate();
                }
              });
            }
          }
        });

        // 3. Actualización OPTIMISTA SÍNCRONA en memoria (0ms) + Cola secuencial hacia Supabase
        // Garantiza que si se escanean 2 o 5 WRs en 1 segundo, el 2.º disparo ya vea el 1.º en itemsRef.current sin esperar a la red
        const currentHojaId = activeHojaIdRef.current;
        const currentOperator = operatorNameRef.current;
        const syncNowIso = new Date().toISOString();
        const prevItemsSnapshot = [...itemsRef.current];
        const optimisticNextItems: ItemCotejo[] = [...prevItemsSnapshot];
        const pendingDbOps: PendingRowDbOp[] = [];

        // Precalcular en O(N) la última fila con datos para evitar O(N²) en hojas grandes
        let lastNonEmptyReconciledIdx = -1;
        for (let idx = reconciledRows.length - 1; idx >= 0; idx--) {
          const r = reconciledRows[idx];
          if (r.consignatario || r.codigoWr || r.tracking || r.notas) {
            lastNonEmptyReconciledIdx = r.itemIdx;
            break;
          }
        }

        let fullSyncNextOrder = getMaxItemOrder(prevItemsSnapshot);

        for (const rec of reconciledRows) {
          const existing = prevItemsSnapshot[rec.itemIdx];
          if (existing) {
            const changed =
              (existing.consignatario || '') !== rec.consignatario ||
              (existing.codigoWr || '') !== rec.codigoWr ||
              (existing.casillero || '') !== rec.casillero ||
              (existing.tracking || '') !== rec.tracking ||
              Number(existing.pesoKg || 0) !== Number(rec.pesoKg || 0) ||
              (existing.posicionEstante || 'REC') !== (rec.posicionEstante || 'REC') ||
              (existing.notas || '') !== rec.notas ||
              existing.estado !== rec.estado;

            if (changed) {
              const hasScanVal = liveMode === 'WR_LOOKUP' ? !!rec.codigoWr : !!rec.tracking;
              const nextVeces = rec.scanChangedInThisEvent
                ? hasScanVal
                  ? (existing.vecesEscaneado || 0) + 1
                  : 0
                : existing.vecesEscaneado || 0;
              const nextEscaneadoEn = rec.scanChangedInThisEvent
                ? hasScanVal
                  ? syncNowIso
                  : null
                : existing.escaneadoEn || null;
              const nextEscaneadoPor = rec.scanChangedInThisEvent
                ? hasScanVal
                  ? currentOperator
                  : null
                : existing.escaneadoPor || null;
              const rowOrder = existing.orden || rec.itemIdx + 1;

              optimisticNextItems[rec.itemIdx] = {
                ...existing,
                consignatario: rec.consignatario,
                codigoWr: rec.codigoWr,
                casillero: rec.casillero,
                tracking: rec.tracking,
                pesoKg: rec.pesoKg,
                posicionEstante: rec.posicionEstante,
                notas: rec.notas,
                estado: rec.estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn || undefined,
                escaneadoPor: nextEscaneadoPor || undefined,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              };

              pendingDbOps.push({
                itemIdx: rec.itemIdx,
                tempOrRealId: existing.id,
                consignatario: rec.consignatario,
                codigoWr: rec.codigoWr,
                casillero: rec.casillero,
                tracking: rec.tracking,
                pesoKg: rec.pesoKg,
                posicionEstante: rec.posicionEstante || 'REC',
                notas: rec.notas,
                estado: rec.estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn,
                escaneadoPor: nextEscaneadoPor,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              });
            }
          } else {
            const hasAnyDataFromHere = rec.itemIdx <= lastNonEmptyReconciledIdx;

            if (hasAnyDataFromHere) {
              const hasScanVal = liveMode === 'WR_LOOKUP' ? !!rec.codigoWr : !!rec.tracking;
              fullSyncNextOrder += 1;
              const rowOrder = fullSyncNextOrder;
              const tempId = `temp-row-${rowOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              const nextVeces = hasScanVal ? 1 : 0;
              const nextEscaneadoEn = hasScanVal ? syncNowIso : null;
              const nextEscaneadoPor = hasScanVal ? currentOperator : null;

              optimisticNextItems[rec.itemIdx] = {
                id: tempId,
                hojaId: currentHojaId,
                consignatario: rec.consignatario,
                codigoWr: rec.codigoWr,
                casillero: rec.casillero,
                tracking: rec.tracking,
                pesoKg: rec.pesoKg || 0,
                posicionEstante: rec.posicionEstante || 'REC',
                notas: rec.notas,
                estado: rec.estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn || undefined,
                escaneadoPor: nextEscaneadoPor || undefined,
                orden: rowOrder,
                creadoEn: syncNowIso,
                actualizadoEn: syncNowIso
              };

              pendingDbOps.push({
                itemIdx: rec.itemIdx,
                tempOrRealId: tempId,
                consignatario: rec.consignatario,
                codigoWr: rec.codigoWr,
                casillero: rec.casillero,
                tracking: rec.tracking,
                pesoKg: rec.pesoKg || 0,
                posicionEstante: rec.posicionEstante || 'REC',
                notas: rec.notas,
                estado: rec.estado,
                vecesEscaneado: nextVeces,
                escaneadoEn: nextEscaneadoEn,
                escaneadoPor: nextEscaneadoPor,
                orden: rowOrder,
                actualizadoEn: syncNowIso
              });
            }
          }
        }

        commitOptimisticAndEnqueueDb(optimisticNextItems, pendingDbOps, currentHojaId);
      }
    );

    return () => {
      disposeDragAutoScroll();
      window.removeEventListener('keydown', handleCaptureKeyDown, true);
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
      hostEl.removeEventListener('pointerdown', handleHostPointerDown, true);
      hostEl.removeEventListener('dblclick', handleHostDblClick, true);
      if (burstAutoCommitTimerRef.current) {
        clearTimeout(burstAutoCommitTimerRef.current);
        burstAutoCommitTimerRef.current = null;
      }
      if (previewRafRef.current) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      selectionDisp?.dispose?.();
      valueChangeDisp?.dispose?.();
      if (openFindRef) {
        openFindRef.current = null;
      }
      univerAPIRef.current = null;
      queueMicrotask(() => {
        try {
          univer.dispose();
        } catch {
          // ignore disposal race
        }
        mountEl.remove();
      });
    };
  }, [activeHojaId, templateMode]);

  // Sincronizar extraCells en modo BLANK solo cuando provienen de una carga inicial/remota (no del propio teclado local)
  useEffect(() => {
    if (templateMode !== 'BLANK') return;
    if (isLocalExtraEditRef.current) {
      isLocalExtraEditRef.current = false;
      return;
    }
    const univerAPI = univerAPIRef.current;
    if (!univerAPI) return;
    const activeWorkbook = univerAPI.getActiveWorkbook();
    const worksheet = activeWorkbook?.getActiveSheet();
    if (!worksheet) return;

    withProgrammaticValue(() => {
      try {
        Object.entries(extraCells || {}).forEach(([key, val]) => {
          if (!val) return;
          const [colLetter, rowStr] = key.split('-');
          const colIdx = SPREADSHEET_COLUMNS.indexOf(colLetter as any);
          const rowNum = Number(rowStr);
          if (colIdx >= 0 && rowNum >= 1) {
            const cellRange = worksheet.getRange(rowNum - 1, colIdx, 1, 1);
            if (String(val).startsWith('=')) {
              cellRange.setValues([[{ f: String(val), p: null, s: STYLE_CELL_DEFAULT }]]);
            } else {
              cellRange.setValues([[{ v: String(val), p: null, s: STYLE_CELL_DEFAULT }]]);
            }
          }
        });
      } catch (err) {
        console.error('[UniverAmexSheet] Error sincronizando extraCells en modo BLANK:', err);
      }
    });
  }, [extraCells, templateMode]);

  // Sincronizar cambios externos de sheetRows (pistola superior, modales, Reiniciar, Realtime) usando diffing por fila
  const offlineSyncCompletedTick = offlineSync?.syncCompletedTick ?? 0;
  useEffect(() => {
    if (templateMode === 'BLANK') return;
    const totalInFlight =
      inFlightDbOpsRef.current + (offlineSyncRef.current?.inFlightOpsRef.current ?? 0);
    if (totalInFlight > 0) {
      pendingExternalSyncRef.current = true;
      return;
    }
    const univerAPI = univerAPIRef.current;
    if (!univerAPI) return;

    const activeWorkbook = univerAPI.getActiveWorkbook();
    const worksheet = activeWorkbook?.getActiveSheet();
    if (!worksheet) return;

    withProgrammaticValue(() => {
      try {
        const currentLen = sheetRows.length;
        const prevLen = previousRowCountRef.current;
        const prevSigs = rowSignaturesRef.current;
        const nextSigs: string[] = new Array(currentLen);

        if (currentLen > 0) {
          const matrix = sheetRows.map(r =>
            templateMode === 'WR_LOOKUP' ? buildLookupRowCells(r) : buildRowCells(r)
          );
          const changedIndices: number[] = [];
          for (let i = 0; i < currentLen; i++) {
            const sig = computeRowSignature(matrix[i]);
            nextSigs[i] = sig;
            if (prevSigs[i] !== sig) {
              changedIndices.push(i);
            }
          }

          if (changedIndices.length > 0) {
            if (changedIndices.length <= 6) {
              for (const idx of changedIndices) {
                worksheet.getRange(idx + 1, 0, 1, 6).setValues([matrix[idx]]);
              }
            } else {
              const minIdx = changedIndices[0];
              const maxIdx = changedIndices[changedIndices.length - 1];
              worksheet
                .getRange(minIdx + 1, 0, maxIdx - minIdx + 1, 6)
                .setValues(matrix.slice(minIdx, maxIdx + 1));
            }
          }
        }

        if (prevLen > currentLen) {
          const diff = prevLen - currentLen;
          const emptyMatrix = Array.from({ length: diff }, () =>
            Array.from({ length: 6 }, () => ({ v: '', p: null, s: STYLE_CELL_DEFAULT }))
          );
          const clearRange = worksheet.getRange(currentLen + 1, 0, diff, 6);
          clearRange.setValues(emptyMatrix);
        }

        rowSignaturesRef.current = nextSigs;
        previousRowCountRef.current = currentLen;

        // Si el usuario estaba escribiendo en vivo en una celda durante una sincronización externa,
        // preservar visible su texto en edición para que no se borre a mitad de tipeo
        if (isBufferEditingRef.current) {
          const editingCoord = liveBufferStartCoordRef.current || cursorCoordRef.current;
          worksheet
            .getRange(editingCoord.row, editingCoord.col, 1, 1)
            .setValues([
              [{ v: liveScanBufferRef.current, t: CELL_TYPE_STRING, p: null, s: STYLE_CELL_TYPING }]
            ]);
        }
      } catch (err) {
        console.error('[UniverAmexSheet] Error sincronizando filas con Univer:', err);
      }
    });
  }, [sheetRows, templateMode, cloudSyncDoneTick, offlineSyncCompletedTick]);

  // Mantener la hoja Univer en modo claro (celdas blancas nítidas, sin inversión automática de UniverJS)
  useEffect(() => {
    syncUniverStylePalette(false);
    const univerAPI = univerAPIRef.current;
    if (!univerAPI) return;
    try {
      if (typeof univerAPI.toggleDarkMode === 'function') {
        univerAPI.toggleDarkMode(false);
      }
    } catch {
      // ignore
    }
  }, [activeHojaId, templateMode]);

  const effectiveIsOnline = offlineSync ? offlineSync.isOnline : true;
  const effectivePendingCount = offlineSync ? offlineSync.pendingCount : 0;
  const effectiveIsSyncing = isSyncingCloud || Boolean(offlineSync?.isSyncing);
  const effectiveSyncError = syncError || offlineSync?.lastSyncError || null;

  // Recalcular tamaño del canvas Univer al mostrar/ocultar el ribbon de formato (+80px de celdas)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raf = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    const t = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 90);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [showFormatRibbon]);

  return (
    <div
      className={showFormatRibbon ? undefined : 'gsheet-univer-compact'}
      style={{
        position: 'relative',
        flex: 1,
        width: '100%',
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#ffffff'
      }}
    >
      {!effectiveIsOnline && (
        <div
          role="status"
          style={{
            position: 'absolute',
            top: 8,
            right: 16,
            zIndex: 50,
            maxWidth: '420px',
            background: 'rgba(180, 83, 9, 0.96)',
            color: '#fffbeb',
            fontSize: '12px',
            fontWeight: 700,
            padding: '7px 12px',
            borderRadius: '10px',
            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.22)',
            border: '1px solid rgba(253, 230, 138, 0.5)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <span>
            {effectivePendingCount > 0
              ? `Sin internet · ${effectivePendingCount} cambio(s) guardados localmente (se subirán al reconectar)`
              : 'Sin internet · Modo local activo (bip, voz y detección funcionan normal)'}
          </span>
        </div>
      )}
      {effectiveIsOnline && effectiveSyncError && (
        <div
          role="alert"
          style={{
            position: 'absolute',
            top: 8,
            right: 16,
            zIndex: 50,
            maxWidth: '460px',
            background: 'rgba(185, 28, 28, 0.96)',
            color: '#fef2f2',
            fontSize: '12px',
            fontWeight: 600,
            padding: '8px 12px',
            borderRadius: '10px',
            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.28)',
            border: '1px solid rgba(254, 202, 202, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <span style={{ lineHeight: 1.35 }}>
            {effectivePendingCount > 0
              ? `Pendiente de subir (${effectivePendingCount}): ${effectiveSyncError}`
              : `Error al guardar: ${effectiveSyncError}`}
          </span>
          {offlineSync && effectivePendingCount > 0 && (
            <button
              type="button"
              onClick={() => offlineSync.retryNow()}
              style={{
                background: 'rgba(255,255,255,0.18)',
                border: '1px solid rgba(255,255,255,0.4)',
                color: '#ffffff',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '11px',
                fontWeight: 700,
                padding: '3px 8px',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              Reintentar
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSyncError(null);
              offlineSync?.clearSyncError();
            }}
            aria-label="Cerrar aviso de error"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fecaca',
              cursor: 'pointer',
              fontSize: '14px',
              lineHeight: 1,
              padding: '0 2px',
              flexShrink: 0
            }}
          >
            ×
          </button>
        </div>
      )}
      {effectiveIsOnline && !effectiveSyncError && (isLoadingItems || effectiveIsSyncing || effectivePendingCount > 0) && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            right: 16,
            zIndex: 40,
            background: effectiveIsSyncing ? 'rgba(3, 105, 161, 0.92)' : 'rgba(15, 23, 42, 0.85)',
            color: '#f8fafc',
            fontSize: '11px',
            fontWeight: 600,
            padding: '4px 10px',
            borderRadius: '999px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            pointerEvents: 'none'
          }}
        >
          <span>
            {effectiveIsSyncing
              ? effectivePendingCount > 0
                ? `Sincronizando (${effectivePendingCount})...`
                : 'Guardando en la nube...'
              : effectivePendingCount > 0
              ? `${effectivePendingCount} pendiente(s)...`
              : 'Sincronizando hoja...'}
          </span>
        </div>
      )}
      <div
        ref={hostRef}
        style={{
          flex: 1,
          width: '100%',
          height: '100%',
          minHeight: 0
        }}
      />
    </div>
  );
}
