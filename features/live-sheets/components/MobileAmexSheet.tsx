'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { soundEffects } from '@/lib/audio/soundEffects';
import { ItemCotejo, Paquete, TipoEstadoItemCotejo } from '@/types';
import {
  ActiveCell,
  CellSelectionRange,
  SheetRow,
  SheetTemplateMode,
  SPREADSHEET_COLUMNS
} from '../types';
import {
  extractLast6Digits,
  extractNormalizedDigits,
  getCodeLookupKeys,
  sanitizeScanInput
} from '../utils/codeFormatters';
import {
  buildCotejoFastIndex,
  matchCodeInCotejoFastIndex
} from '../utils/cotejoFastIndex';
import {
  BURST_AUTO_COMMIT_DELAY_MS,
  CellMoveDirection,
  computeNextCellAfterMove,
  createBurstTrackerState,
  extractBarcodeFromInputBurst,
  markAutoCommit,
  recordPrintableKey,
  resetBurstStreak,
  resolveMobileScanTarget,
  shouldAbsorbTrailingTerminator,
  shouldCommitOnSpace,
  shouldScheduleAutoBurstCommit
} from '../utils/mobileBarcodeBuffer';
import { formatEstadoAmexLabel } from '../hooks/useLiveSheetsData';
import type { SheetOfflineSyncBridge } from './UniverAmexSheet';

export interface MobileAmexSheetProps {
  activeHojaId: string;
  templateMode?: SheetTemplateMode;
  isLoadingItems: boolean;
  items: ItemCotejo[];
  setItems: React.Dispatch<React.SetStateAction<ItemCotejo[]>>;
  sheetRows: SheetRow[];
  paquetes: Paquete[];
  operatorName: string;
  extraCells: Record<string, string>;
  setExtraCells: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  persistExtraCells: (nextExtra: Record<string, string>) => Promise<void>;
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
}

type MobileFilterMode = 'all' | 'found' | 'not_found' | 'pending';

const COTEJO_HEADERS = [
  'NOMBRE',
  'CODIGO WR',
  'TIB',
  'ESCANEADO',
  'ESTADO',
  'NOMBRE ESCANEADO'
];

const WR_LOOKUP_HEADERS = [
  'CODIGO WR',
  'CLIENTE',
  'TRACKING',
  'PESO (KG)',
  'UBICACIÓN',
  'ESTADO AMEX'
];

const ROW_HEIGHT = 38;
const OVERSCAN_ROWS = 14;

function getMobileColWidth(col: string, mode: SheetTemplateMode): number {
  if (mode === 'BLANK') return 118;
  if (mode === 'WR_LOOKUP') {
    switch (col) {
      case 'A': return 138;
      case 'B': return 175;
      case 'C': return 135;
      case 'D': return 86;
      case 'E': return 108;
      case 'F': return 126;
      default: return 104;
    }
  }
  switch (col) {
    case 'A': return 165;
    case 'B': return 134;
    case 'C': return 84;
    case 'D': return 138;
    case 'E': return 122;
    case 'F': return 165;
    default: return 104;
  }
}

interface DisplayRowEntry {
  /** Número de fila 1-based en la hoja (en BLANK empieza en 1; en COTEJO/WR_LOOKUP empieza en 2) */
  sheetRowNum: number;
  /** Índice 0-based dentro de `items`/`sheetRows` (-1 en BLANK) */
  itemIdx: number;
  rowData?: SheetRow;
}

export default function MobileAmexSheet({
  activeHojaId,
  templateMode = 'COTEJO',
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
  activeCell,
  setActiveCell,
  setSelectionRange,
  broadcastActiveCell,
  offlineSync
}: MobileAmexSheetProps) {
  const isBlankMode = templateMode === 'BLANK';
  const isWrLookupMode = templateMode === 'WR_LOOKUP';
  const scanColLetter = isWrLookupMode ? 'A' : 'D';

  const scrollRef = useRef<HTMLDivElement>(null);
  const formulaInputRef = useRef<HTMLInputElement>(null);
  const dbSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightDbOpsRef = useRef<number>(0);
  const itemsRef = useRef<ItemCotejo[]>(items);
  itemsRef.current = items;

  const [filterMode, setFilterMode] = useState<MobileFilterMode>('all');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const [editorText, setEditorText] = useState('');
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [scanPreview, setScanPreview] = useState<{
    col: string;
    row: number;
    text: string;
  } | null>(null);
  const [justCommittedKey, setJustCommittedKey] = useState<string | null>(null);
  const lastTapRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const commitFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs síncronas para captura global de pistola Bluetooth/USB-OTG (< 0.01ms)
  const liveScanBufferRef = useRef<string>('');
  const liveScanStartCoordRef = useRef<{ col: string; row: number } | null>(null);
  const burstTrackerRef = useRef(createBurstTrackerState());
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fxBurstTrackerRef = useRef(createBurstTrackerState());
  const fxBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCellRef = useRef<ActiveCell>(activeCell);
  const extraCellsRef = useRef<Record<string, string>>(extraCells);
  const isEditorDirtyRef = useRef<boolean>(isEditorDirty);
  const editorTextRef = useRef<string>(editorText);

  useEffect(() => {
    activeCellRef.current = activeCell;
  }, [activeCell]);
  useEffect(() => {
    extraCellsRef.current = extraCells;
  }, [extraCells]);
  useEffect(() => {
    isEditorDirtyRef.current = isEditorDirty;
  }, [isEditorDirty]);
  useEffect(() => {
    editorTextRef.current = editorText;
  }, [editorText]);

  // Reiniciar estado local cuando cambia de hoja o plantilla
  useEffect(() => {
    setFilterMode('all');
    setIsSearchOpen(false);
    setSearchQuery('');
    setSyncError(null);
    setScanPreview(null);
    liveScanBufferRef.current = '';
    liveScanStartCoordRef.current = null;
    resetBurstStreak(burstTrackerRef.current);
    resetBurstStreak(fxBurstTrackerRef.current);
    if (burstTimerRef.current) {
      clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
    if (fxBurstTimerRef.current) {
      clearTimeout(fxBurstTimerRef.current);
      fxBurstTimerRef.current = null;
    }
    const defaultCol = templateMode === 'COTEJO' ? 'D' : 'A';
    const defaultRow = templateMode === 'BLANK' ? 1 : 2;
    setActiveCell({ col: defaultCol, row: defaultRow, val: '' });
    setSelectionRange({
      startCol: defaultCol,
      startRow: defaultRow,
      endCol: defaultCol,
      endRow: defaultRow
    });
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
    setScrollTop(0);
  }, [activeHojaId, templateMode, setActiveCell, setSelectionRange]);

  // Índice O(1) de paquetes por WR para WR_LOOKUP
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

  // Índice O(1) del manifiesto para COTEJO
  const cotejoFastIndex = useMemo(() => {
    if (templateMode !== 'COTEJO') return null;
    return buildCotejoFastIndex(items);
  }, [items, templateMode]);

  // Determinar columnas visibles: A..F + columnas extra usadas (o A..Z en BLANK)
  const visibleColumns = useMemo(() => {
    if (isBlankMode) {
      return [...SPREADSHEET_COLUMNS];
    }
    let maxColIdx = 5; // A..F siempre visibles
    for (const key of Object.keys(extraCells || {})) {
      if (!extraCells[key]) continue;
      const [colLetter] = key.split('-');
      const idx = SPREADSHEET_COLUMNS.indexOf(colLetter as (typeof SPREADSHEET_COLUMNS)[number]);
      if (idx > maxColIdx) maxColIdx = idx;
    }
    // Dejar al menos 2 columnas extra libres a la derecha (G, H) para notas rápidas
    const finalMax = Math.min(SPREADSHEET_COLUMNS.length - 1, Math.max(7, maxColIdx + 1));
    return SPREADSHEET_COLUMNS.slice(0, finalMax + 1);
  }, [isBlankMode, extraCells]);

  // Contadores de filtros rápidos
  const filterCounts = useMemo(() => {
    if (isBlankMode) {
      return { all: 0, found: 0, notFound: 0, pending: 0 };
    }
    let found = 0;
    let notFound = 0;
    let pending = 0;
    for (const r of sheetRows) {
      if (isWrLookupMode) {
        if (r.estado === 'ENCONTRADO') found += 1;
        else if (r.estado === 'NO ENCONTRADO') notFound += 1;
      } else {
        if (r.estado === 'ENCONTRADO') found += 1;
        else if (r.estado === 'NO ENCONTRADO') notFound += 1;
        if (r.codigoWarehouse && !r.isManifestFound) pending += 1;
      }
    }
    return {
      all: sheetRows.length,
      found,
      notFound,
      pending
    };
  }, [isBlankMode, isWrLookupMode, sheetRows]);

  // Filas visibles según filtro activo y búsqueda rápida
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const displayRows = useMemo<DisplayRowEntry[]>(() => {
    if (isBlankMode) {
      let maxUsedRow = 1;
      for (const key of Object.keys(extraCells || {})) {
        if (!extraCells[key]) continue;
        const rowNum = Number(key.split('-')[1]);
        if (!isNaN(rowNum) && rowNum > maxUsedRow) maxUsedRow = rowNum;
      }
      const totalBlankRows = Math.max(100, maxUsedRow + 35);
      if (!normalizedQuery) {
        const list: DisplayRowEntry[] = new Array(totalBlankRows);
        for (let i = 0; i < totalBlankRows; i++) {
          list[i] = { sheetRowNum: i + 1, itemIdx: -1 };
        }
        return list;
      }
      const matchingRowNums = new Set<number>();
      for (const [key, val] of Object.entries(extraCells || {})) {
        if (val && val.toLowerCase().includes(normalizedQuery)) {
          const rowNum = Number(key.split('-')[1]);
          if (!isNaN(rowNum) && rowNum >= 1) matchingRowNums.add(rowNum);
        }
      }
      return Array.from(matchingRowNums)
        .sort((a, b) => a - b)
        .map((sheetRowNum) => ({ sheetRowNum, itemIdx: -1 }));
    }

    if (filterMode === 'all' && !normalizedQuery) {
      const totalRows = Math.max(80, sheetRows.length + 35);
      const list: DisplayRowEntry[] = new Array(totalRows);
      for (let i = 0; i < totalRows; i++) {
        list[i] = {
          sheetRowNum: i + 2,
          itemIdx: i,
          rowData: i < sheetRows.length ? sheetRows[i] : undefined
        };
      }
      return list;
    }

    const filtered: DisplayRowEntry[] = [];
    for (let i = 0; i < sheetRows.length; i++) {
      const r = sheetRows[i];
      if (filterMode === 'found' && r.estado !== 'ENCONTRADO') continue;
      if (filterMode === 'not_found' && r.estado !== 'NO ENCONTRADO') continue;
      if (filterMode === 'pending' && !(r.codigoWarehouse && !r.isManifestFound)) continue;

      if (normalizedQuery) {
        const haystack = [
          r.nombre,
          r.codigoWarehouse,
          r.codigoTib,
          r.codigoEscaneado,
          r.estado,
          r.nombreEscaneado,
          r.ubicacion,
          r.estadoAmexLabel
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) continue;
      }

      filtered.push({ sheetRowNum: i + 2, itemIdx: i, rowData: r });
    }
    return filtered;
  }, [extraCells, filterMode, isBlankMode, normalizedQuery, sheetRows]);

  // Leer texto de una celda dada (col, rowNum 1-based)
  const readCellText = useCallback(
    (col: string, rowNum: number): string => {
      if (isBlankMode) {
        return extraCells[`${col}-${rowNum}`] || '';
      }
      const idx = rowNum - 2;
      const r = idx >= 0 && idx < sheetRows.length ? sheetRows[idx] : undefined;
      if (r) {
        if (isWrLookupMode) {
          if (col === 'A') return r.codigoWarehouse || '';
          if (col === 'B') return r.nombre || '';
          if (col === 'C') return r.codigoTib || '';
          if (col === 'D') return r.pesoKg || '';
          if (col === 'E') return r.ubicacion || '';
          if (col === 'F') return r.estadoAmexLabel || '';
        } else {
          if (col === 'A') return r.nombre || '';
          if (col === 'B') return r.codigoWarehouse || '';
          if (col === 'C') return r.codigoTib || '';
          if (col === 'D') return r.codigoEscaneado || '';
          if (col === 'E') return r.estado || '';
          if (col === 'F') return r.nombreEscaneado || '';
        }
      }
      return extraCells[`${col}-${rowNum}`] || '';
    },
    [extraCells, isBlankMode, isWrLookupMode, sheetRows]
  );

  // Sincronizar la barra de edición cuando cambia la celda activa o los datos externos
  const activeCellValue = readCellText(activeCell.col, activeCell.row);
  useEffect(() => {
    if (!isEditorDirty) {
      setEditorText(activeCellValue);
    }
  }, [activeCell.col, activeCell.row, activeCellValue, isEditorDirty]);

  // Medir alto del viewport de scroll y escuchar scroll pasivo
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const measure = () => {
      setViewportHeight(el.clientHeight || 520);
    };
    measure();

    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (scrollRef.current) {
          setScrollTop(scrollRef.current.scrollTop);
        }
      });
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  // Helper: desplazar suavemente hasta una coordenada específica
  const scrollToCell = useCallback(
    (col: string, sheetRowNum: number) => {
      const vp = scrollRef.current;
      if (!vp) return;

      const displayIdx = displayRows.findIndex((r) => r.sheetRowNum === sheetRowNum);
      if (displayIdx !== -1) {
        const headerOffset = isBlankMode ? 32 : 66;
        const targetTop = displayIdx * ROW_HEIGHT;
        const visibleHeight = Math.max(ROW_HEIGHT * 2, vp.clientHeight - headerOffset);
        if (targetTop < vp.scrollTop + 12) {
          vp.scrollTop = Math.max(0, targetTop - 16);
        } else if (targetTop + ROW_HEIGHT > vp.scrollTop + visibleHeight - 12) {
          vp.scrollTop = Math.max(0, targetTop - visibleHeight + ROW_HEIGHT * 2.5);
        }
      }

      const colIdx = visibleColumns.indexOf(col as (typeof SPREADSHEET_COLUMNS)[number]);
      if (colIdx !== -1) {
        let leftPx = 0;
        for (let i = 0; i < colIdx; i++) {
          leftPx += getMobileColWidth(visibleColumns[i], templateMode);
        }
        const colW = getMobileColWidth(col, templateMode);
        const rowNumWidth = 42;
        const visibleWidth = Math.max(120, vp.clientWidth - rowNumWidth);
        if (leftPx < vp.scrollLeft + 8) {
          vp.scrollLeft = Math.max(0, leftPx - 8);
        } else if (leftPx + colW > vp.scrollLeft + visibleWidth - 8) {
          vp.scrollLeft = Math.max(0, leftPx + colW - visibleWidth + 12);
        }
      }
    },
    [displayRows, isBlankMode, templateMode, visibleColumns]
  );

  // Mantener visible la celda cuando cambia por escaneo externo (cámara o barra superior)
  const prevScrolledCoordRef = useRef<string>('');
  useEffect(() => {
    const key = `${activeCell.col}-${activeCell.row}`;
    if (prevScrolledCoordRef.current === key) return;
    prevScrolledCoordRef.current = key;
    if (filterMode === 'all') {
      requestAnimationFrame(() => {
        scrollToCell(activeCell.col, activeCell.row);
      });
    }
  }, [activeCell.col, activeCell.row, filterMode, scrollToCell]);

  // Encolar guardado en Supabase (misma garantía secuencial que Univer)
  const enqueueDbOps = useCallback(
    (
      optimisticNextItems: ItemCotejo[],
      pendingDbOps: Array<{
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
      }>
    ) => {
      if (pendingDbOps.length === 0) return;

      const currentHojaId = activeHojaId;
      itemsRef.current = optimisticNextItems;
      setItems(optimisticNextItems);

      if (offlineSync) {
        offlineSync.enqueueRows(pendingDbOps, currentHojaId);
        return;
      }

      inFlightDbOpsRef.current += 1;
      setIsSyncingCloud(true);

      dbSyncQueueRef.current = dbSyncQueueRef.current
        .then(async () => {
          const upsertBatch: Array<Record<string, unknown>> = [];
          const newPayloads: Array<Record<string, unknown>> = [];

          for (const op of pendingDbOps) {
            const latestItem = itemsRef.current[op.itemIdx];
            const resolvedId =
              latestItem && !latestItem.id.startsWith('temp-')
                ? latestItem.id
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
              const insertedByOrder = new Map<
                number,
                { id: string; orden?: number; creado_en?: string; actualizado_en?: string }
              >();
              for (const row of inserted as Array<{
                id: string;
                orden?: number;
                creado_en?: string;
                actualizado_en?: string;
              }>) {
                if (typeof row.orden === 'number') {
                  insertedByOrder.set(row.orden, row);
                }
              }

              setItems((prev) => {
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
        .catch((err) => {
          console.error('[MobileAmexSheet] Error al guardar:', err);
          const msg =
            err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
              ? err.message
              : String(err || 'Error al guardar en la nube');
          setSyncError(msg.slice(0, 140));
        })
        .finally(() => {
          inFlightDbOpsRef.current = Math.max(0, inFlightDbOpsRef.current - 1);
          if (inFlightDbOpsRef.current === 0) {
            setIsSyncingCloud(false);
          }
        });
    },
    [activeHojaId, offlineSync, setItems]
  );

  // Guardar valor editado en la celda (col, rowNum 1-based) y mover opcionalmente
  const commitCellValue = useCallback(
    (
      col: string,
      rowNum: number,
      rawValue: string,
      moveDirection: CellMoveDirection | boolean = 'NONE'
    ) => {
      const resolvedMove: CellMoveDirection =
        typeof moveDirection === 'boolean'
          ? moveDirection
            ? 'DOWN'
            : 'NONE'
          : moveDirection;
      const trimmed = extractBarcodeFromInputBurst(rawValue);
      setIsEditorDirty(false);

      const flashCell = (flashCol: string, flashRow: number) => {
        if (commitFlashTimerRef.current) {
          clearTimeout(commitFlashTimerRef.current);
        }
        setJustCommittedKey(`${flashCol}-${flashRow}`);
        commitFlashTimerRef.current = setTimeout(() => {
          setJustCommittedKey(null);
          commitFlashTimerRef.current = null;
        }, 550);
      };

      const applyMove = (fromCol: string, fromRow: number) => {
        if (resolvedMove === 'NONE') return;
        const maxRow = Math.max(
          fromRow + 5,
          displayRows.length > 0
            ? displayRows[displayRows.length - 1].sheetRowNum + 5
            : fromRow + 5
        );
        const nextCoord = computeNextCellAfterMove(
          fromCol,
          fromRow,
          resolvedMove,
          templateMode,
          visibleColumns,
          maxRow
        );
        setActiveCell({ col: nextCoord.col, row: nextCoord.row, val: '' });
        setSelectionRange({
          startCol: nextCoord.col,
          startRow: nextCoord.row,
          endCol: nextCoord.col,
          endRow: nextCoord.row
        });
        setEditorText(readCellText(nextCoord.col, nextCoord.row));
        broadcastActiveCell(nextCoord.col, nextCoord.row);
        requestAnimationFrame(() => {
          scrollToCell(nextCoord.col, nextCoord.row);
        });
      };

      // 1. Modo BLANK o columnas extra G..Z
      const colIdx = SPREADSHEET_COLUMNS.indexOf(col as (typeof SPREADSHEET_COLUMNS)[number]);
      if (isBlankMode || colIdx >= 6) {
        const key = `${col}-${rowNum}`;
        const nextExtra = { ...extraCellsRef.current };
        if (trimmed) nextExtra[key] = trimmed;
        else delete nextExtra[key];
        extraCellsRef.current = nextExtra;
        setExtraCells(nextExtra);
        void persistExtraCells(nextExtra);
        if (trimmed) flashCell(col, rowNum);
        applyMove(col, rowNum);
        return;
      }

      const itemIdx = rowNum - 2;
      if (itemIdx < 0) return;

      const prevItems = itemsRef.current;
      const existing = prevItems[itemIdx];
      const nowIso = new Date().toISOString();

      const optimisticNext = [...prevItems];
      const pendingOps: Parameters<typeof enqueueDbOps>[1] = [];
      let nextAvailableOrder = prevItems.reduce((acc, it) => Math.max(acc, it.orden || 0), prevItems.length);

      const ensureGapRows = () => {
        for (let gapIdx = prevItems.length; gapIdx < itemIdx; gapIdx++) {
          nextAvailableOrder += 1;
          const gapOrder = nextAvailableOrder;
          const gapId = `temp-row-${gapOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          optimisticNext[gapIdx] = {
            id: gapId,
            hojaId: activeHojaId,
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
            creadoEn: nowIso,
            actualizadoEn: nowIso
          };
          pendingOps.push({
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
            actualizadoEn: nowIso
          });
        }
      };

      // 2. Modo WR_LOOKUP
      if (isWrLookupMode) {
        if (col === 'A') {
          const cleanCode = sanitizeScanInput(trimmed);
          const cleanDigits = extractNormalizedDigits(cleanCode);
          let dbPkg: Paquete | undefined;
          if (cleanCode) {
            for (const k of getCodeLookupKeys(cleanCode)) {
              const hit = paquetesByWrMap.get(k);
              if (hit) {
                dbPkg = hit;
                break;
              }
            }
          }

          const isFound = !!dbPkg;
          const resolvedWr = cleanCode
            ? dbPkg?.numeroReciboBodega?.toUpperCase() || cleanCode
            : '';
          const resolvedClient = (dbPkg?.nombreConsignatario || '').trim();
          const hasValidClient =
            !!resolvedClient &&
            resolvedClient !== '[NOMBRE]' &&
            resolvedClient !== 'CLIENTE AMEX' &&
            resolvedClient !== 'NO ASIGNADO';

          if (cleanCode) {
            playScanFeedback(isFound, hasValidClient, resolvedClient);
          }

          const displayClient = cleanCode
            ? isFound
              ? resolvedClient || 'CLIENTE AMEX'
              : 'NO ENCONTRADO EN BD'
            : '';
          const displayTracking = cleanCode ? (isFound ? (dbPkg?.tracking || '—').trim() : '—') : '';
          const displayPeso = cleanCode && isFound ? Number(dbPkg?.pesoKg || 0) : 0;
          const displayUbicacion = cleanCode
            ? isFound
              ? dbPkg?.posicionEstante ||
                (dbPkg?.anaquel && dbPkg?.piso ? `${dbPkg.anaquel}-${dbPkg.piso}` : dbPkg?.anaquel) ||
                'OFI'
              : 'REC'
            : 'REC';
          const displayEstadoAmex = cleanCode
            ? isFound
              ? formatEstadoAmexLabel(dbPkg?.estadoAmex, dbPkg?.ubicacionActual)
              : 'NO REGISTRADO'
            : '';
          const rowEstado: TipoEstadoItemCotejo = cleanCode
            ? isFound
              ? 'ESCANEADO'
              : 'NO_LISTADO'
            : 'PENDIENTE';
          const nextCasillero = cleanCode ? cleanDigits || extractLast6Digits(resolvedWr) : '';

          if (existing) {
            const rowOrder = existing.orden || itemIdx + 1;
            const nextVeces = cleanCode ? (existing.vecesEscaneado || 0) + 1 : 0;
            const nextEn = cleanCode ? nowIso : null;
            const nextPor = cleanCode ? operatorName : null;
            optimisticNext[itemIdx] = {
              ...existing,
              codigoWr: resolvedWr,
              casillero: nextCasillero,
              consignatario: displayClient,
              tracking: displayTracking,
              pesoKg: displayPeso,
              posicionEstante: displayUbicacion,
              notas: displayEstadoAmex,
              estado: rowEstado,
              vecesEscaneado: nextVeces,
              escaneadoEn: nextEn || undefined,
              escaneadoPor: nextPor || undefined,
              orden: rowOrder,
              actualizadoEn: nowIso
            };
            pendingOps.push({
              itemIdx,
              tempOrRealId: existing.id,
              consignatario: displayClient,
              codigoWr: resolvedWr,
              casillero: nextCasillero,
              tracking: displayTracking,
              pesoKg: displayPeso,
              posicionEstante: displayUbicacion,
              notas: displayEstadoAmex,
              estado: rowEstado,
              vecesEscaneado: nextVeces,
              escaneadoEn: nextEn,
              escaneadoPor: nextPor,
              orden: rowOrder,
              actualizadoEn: nowIso
            });
          } else if (cleanCode) {
            ensureGapRows();
            nextAvailableOrder += 1;
            const rowOrder = nextAvailableOrder;
            const tempId = `temp-row-${rowOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            optimisticNext[itemIdx] = {
              id: tempId,
              hojaId: activeHojaId,
              consignatario: displayClient,
              codigoWr: resolvedWr,
              casillero: nextCasillero,
              tracking: displayTracking,
              pesoKg: displayPeso,
              posicionEstante: displayUbicacion,
              notas: displayEstadoAmex,
              estado: rowEstado,
              vecesEscaneado: 1,
              escaneadoEn: nowIso,
              escaneadoPor: operatorName,
              orden: rowOrder,
              creadoEn: nowIso,
              actualizadoEn: nowIso
            };
            pendingOps.push({
              itemIdx,
              tempOrRealId: tempId,
              consignatario: displayClient,
              codigoWr: resolvedWr,
              casillero: nextCasillero,
              tracking: displayTracking,
              pesoKg: displayPeso,
              posicionEstante: displayUbicacion,
              notas: displayEstadoAmex,
              estado: rowEstado,
              vecesEscaneado: 1,
              escaneadoEn: nowIso,
              escaneadoPor: operatorName,
              orden: rowOrder,
              actualizadoEn: nowIso
            });
          }

          enqueueDbOps(optimisticNext, pendingOps);

          if (cleanCode) flashCell('A', rowNum);
          applyMove('A', rowNum);
        } else if (resolvedMove !== 'NONE') {
          applyMove(col, rowNum);
        }
        return;
      }

      // 3. Modo COTEJO
      let nextConsignatario = existing?.consignatario || '';
      let nextCodigoWr = existing?.codigoWr || '';
      let nextCasillero = existing?.casillero || '';
      let nextTracking = existing?.tracking || '';
      let nextNotas = existing?.notas || '';
      let nextEstado: TipoEstadoItemCotejo = existing?.estado || 'PENDIENTE';
      let nextVeces = existing?.vecesEscaneado || 0;
      let nextEscaneadoEn: string | null = existing?.escaneadoEn || null;
      let nextEscaneadoPor: string | null = existing?.escaneadoPor || null;

      if (col === 'A') {
        nextConsignatario = trimmed;
      } else if (col === 'B') {
        nextCodigoWr = trimmed;
        nextCasillero = extractLast6Digits(trimmed);
      } else if (col === 'C') {
        nextCasillero = trimmed;
      } else if (col === 'D') {
        if (trimmed) {
          const idx = cotejoFastIndex || buildCotejoFastIndex(prevItems);
          const match = matchCodeInCotejoFastIndex(idx, trimmed);
          playScanFeedback(match.isMatch, match.hasValidName, match.clientName);

          nextTracking = match.cleanCode;
          nextEstado = match.isMatch ? 'ESCANEADO' : 'NO_LISTADO';
          nextNotas = match.isMatch ? match.resolvedName : 'NO ASIGNADO';
          nextVeces = (existing?.vecesEscaneado || 0) + 1;
          nextEscaneadoEn = nowIso;
          nextEscaneadoPor = operatorName;
        } else {
          nextTracking = '';
          nextEstado = 'PENDIENTE';
          nextNotas = '';
          nextVeces = 0;
          nextEscaneadoEn = null;
          nextEscaneadoPor = null;
        }
      } else if (col === 'E') {
        const upper = trimmed.toUpperCase();
        nextEstado =
          upper === 'ENCONTRADO' || upper === 'ESCANEADO'
            ? 'ESCANEADO'
            : upper === 'NO ENCONTRADO' || upper === 'NO_LISTADO'
            ? 'NO_LISTADO'
            : 'PENDIENTE';
      } else if (col === 'F') {
        nextNotas = trimmed;
      }

      if (existing) {
        const rowOrder = existing.orden || itemIdx + 1;
        optimisticNext[itemIdx] = {
          ...existing,
          consignatario: nextConsignatario,
          codigoWr: nextCodigoWr,
          casillero: nextCasillero,
          tracking: nextTracking,
          notas: nextNotas,
          estado: nextEstado,
          vecesEscaneado: nextVeces,
          escaneadoEn: nextEscaneadoEn || undefined,
          escaneadoPor: nextEscaneadoPor || undefined,
          orden: rowOrder,
          actualizadoEn: nowIso
        };
        pendingOps.push({
          itemIdx,
          tempOrRealId: existing.id,
          consignatario: nextConsignatario,
          codigoWr: nextCodigoWr,
          casillero: nextCasillero,
          tracking: nextTracking,
          pesoKg: existing.pesoKg || 0,
          posicionEstante: existing.posicionEstante || 'REC',
          notas: nextNotas,
          estado: nextEstado,
          vecesEscaneado: nextVeces,
          escaneadoEn: nextEscaneadoEn,
          escaneadoPor: nextEscaneadoPor,
          orden: rowOrder,
          actualizadoEn: nowIso
        });
      } else if (nextConsignatario || nextCodigoWr || nextCasillero || nextTracking || nextNotas) {
        ensureGapRows();
        nextAvailableOrder += 1;
        const rowOrder = nextAvailableOrder;
        const tempId = `temp-row-${rowOrder}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        optimisticNext[itemIdx] = {
          id: tempId,
          hojaId: activeHojaId,
          consignatario: nextConsignatario,
          codigoWr: nextCodigoWr,
          casillero: nextCasillero,
          tracking: nextTracking,
          pesoKg: 0,
          posicionEstante: 'REC',
          notas: nextNotas,
          estado: nextEstado,
          vecesEscaneado: nextVeces,
          escaneadoEn: nextEscaneadoEn || undefined,
          escaneadoPor: nextEscaneadoPor || undefined,
          orden: rowOrder,
          creadoEn: nowIso,
          actualizadoEn: nowIso
        };
        pendingOps.push({
          itemIdx,
          tempOrRealId: tempId,
          consignatario: nextConsignatario,
          codigoWr: nextCodigoWr,
          casillero: nextCasillero,
          tracking: nextTracking,
          pesoKg: 0,
          posicionEstante: 'REC',
          notas: nextNotas,
          estado: nextEstado,
          vecesEscaneado: nextVeces,
          escaneadoEn: nextEscaneadoEn,
          escaneadoPor: nextEscaneadoPor,
          orden: rowOrder,
          actualizadoEn: nowIso
        });
      }

      enqueueDbOps(optimisticNext, pendingOps);

      if (trimmed) flashCell(col, rowNum);
      applyMove(col, rowNum);
    },
    [
      activeHojaId,
      broadcastActiveCell,
      cotejoFastIndex,
      displayRows,
      enqueueDbOps,
      isBlankMode,
      isWrLookupMode,
      operatorName,
      paquetesByWrMap,
      persistExtraCells,
      playScanFeedback,
      readCellText,
      scrollToCell,
      setActiveCell,
      setExtraCells,
      setSelectionRange,
      templateMode,
      visibleColumns
    ]
  );

  const commitCellValueRef = useRef(commitCellValue);
  useEffect(() => {
    commitCellValueRef.current = commitCellValue;
  }, [commitCellValue]);

  // Mover selección sin modificar la celda (flechas / botones rápidos ↑↓)
  const moveSelection = useCallback(
    (direction: CellMoveDirection) => {
      if (direction === 'NONE') return;
      if (isEditorDirtyRef.current) {
        commitCellValueRef.current(
          activeCellRef.current.col,
          activeCellRef.current.row,
          editorTextRef.current,
          direction
        );
        return;
      }

      const maxRow = Math.max(
        activeCellRef.current.row + 5,
        displayRows.length > 0
          ? displayRows[displayRows.length - 1].sheetRowNum + 5
          : activeCellRef.current.row + 5
      );
      const nextCoord = computeNextCellAfterMove(
        activeCellRef.current.col,
        activeCellRef.current.row,
        direction,
        templateMode,
        visibleColumns,
        maxRow
      );
      const nextVal = readCellText(nextCoord.col, nextCoord.row);
      setActiveCell({ col: nextCoord.col, row: nextCoord.row, val: nextVal });
      setSelectionRange({
        startCol: nextCoord.col,
        startRow: nextCoord.row,
        endCol: nextCoord.col,
        endRow: nextCoord.row
      });
      setEditorText(nextVal);
      setIsEditorDirty(false);
      broadcastActiveCell(nextCoord.col, nextCoord.row);
      requestAnimationFrame(() => {
        scrollToCell(nextCoord.col, nextCoord.row);
      });
    },
    [
      broadcastActiveCell,
      displayRows,
      readCellText,
      scrollToCell,
      setActiveCell,
      setSelectionRange,
      templateMode,
      visibleColumns
    ]
  );

  const moveSelectionRef = useRef(moveSelection);
  useEffect(() => {
    moveSelectionRef.current = moveSelection;
  }, [moveSelection]);

  // Limpiar timers al desmontar
  useEffect(() => {
    return () => {
      if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
      if (fxBurstTimerRef.current) clearTimeout(fxBurstTimerRef.current);
      if (commitFlashTimerRef.current) clearTimeout(commitFlashTimerRef.current);
    };
  }, []);

  // Interceptor global de pistola Bluetooth / USB-OTG en fase CAPTURE (paridad 1:1 con PC UniverAmexSheet)
  useEffect(() => {
    const clearLiveBuffer = () => {
      if (burstTimerRef.current) {
        clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      liveScanBufferRef.current = '';
      liveScanStartCoordRef.current = null;
      setScanPreview(null);
    };

    const commitLiveBuffer = (
      direction: CellMoveDirection,
      source: 'TERMINATOR' | 'AUTO_BURST' = 'TERMINATOR'
    ) => {
      const text = liveScanBufferRef.current;
      const startCoord = liveScanStartCoordRef.current;
      clearLiveBuffer();

      if (source === 'AUTO_BURST') {
        markAutoCommit(burstTrackerRef.current, performance.now());
      } else {
        resetBurstStreak(burstTrackerRef.current);
      }

      if (!startCoord || !text.trim()) return;
      commitCellValueRef.current(startCoord.col, startCoord.row, text, direction);
    };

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
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="dialog"]')) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const now = performance.now();
      const isBuffering = Boolean(liveScanStartCoordRef.current);

      // Absorber Enter/Tab/Espacio rezagado justo tras un auto-commit de ráfaga
      if (!isBuffering && shouldAbsorbTrailingTerminator(burstTrackerRef.current, e.key, now)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Espacio como sufijo de pistola: si viene de una ráfaga rápida (>= 4 teclas), confirmar y bajar 1 celda
      if (e.key === ' ' && isBuffering && shouldCommitOnSpace(burstTrackerRef.current, liveScanBufferRef.current, now)) {
        e.preventDefault();
        e.stopPropagation();
        commitLiveBuffer('DOWN', 'TERMINATOR');
        return;
      }

      // Carácter imprimible (pistola lectora o teclado físico)
      if (e.key.length === 1) {
        e.preventDefault();
        e.stopPropagation();

        if (!isBuffering) {
          soundEffects.primeAudio();
          const { targetCol, targetRow } = resolveMobileScanTarget(
            activeCellRef.current.col,
            activeCellRef.current.row,
            templateMode
          );
          liveScanStartCoordRef.current = { col: targetCol, row: targetRow };
          if (targetCol !== activeCellRef.current.col || targetRow !== activeCellRef.current.row) {
            setActiveCell({ col: targetCol, row: targetRow, val: '' });
            setSelectionRange({
              startCol: targetCol,
              startRow: targetRow,
              endCol: targetCol,
              endRow: targetRow
            });
          }
        }

        recordPrintableKey(burstTrackerRef.current, now);
        liveScanBufferRef.current += e.key;
        const coord = liveScanStartCoordRef.current!;
        const previewText = liveScanBufferRef.current;
        setScanPreview({ col: coord.col, row: coord.row, text: previewText });
        setEditorText(previewText);

        if (burstTimerRef.current) {
          clearTimeout(burstTimerRef.current);
          burstTimerRef.current = null;
        }
        if (shouldScheduleAutoBurstCommit(burstTrackerRef.current)) {
          burstTimerRef.current = setTimeout(() => {
            commitLiveBuffer('DOWN', 'AUTO_BURST');
          }, BURST_AUTO_COMMIT_DELAY_MS);
        }
        return;
      }

      // Teclas de control cuando hay buffer activo
      if (isBuffering) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          if (burstTimerRef.current) {
            clearTimeout(burstTimerRef.current);
            burstTimerRef.current = null;
          }
          resetBurstStreak(burstTrackerRef.current);
          liveScanBufferRef.current = liveScanBufferRef.current.slice(0, -1);
          const coord = liveScanStartCoordRef.current!;
          setScanPreview({ col: coord.col, row: coord.row, text: liveScanBufferRef.current });
          setEditorText(liveScanBufferRef.current);
          return;
        }

        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          const coord = liveScanStartCoordRef.current!;
          clearLiveBuffer();
          resetBurstStreak(burstTrackerRef.current);
          setEditorText(readCellText(coord.col, coord.row));
          return;
        }

        if (e.key === 'Enter' || e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          commitLiveBuffer('DOWN', 'TERMINATOR');
          return;
        }

        if (e.key === 'Tab' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          commitLiveBuffer('RIGHT', 'TERMINATOR');
          return;
        }

        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          commitLiveBuffer('UP', 'TERMINATOR');
          return;
        }

        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          commitLiveBuffer('LEFT', 'TERMINATOR');
          return;
        }
        return;
      }

      // Navegación con flechas de teclado físico sin buffer activo
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        moveSelectionRef.current('DOWN');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveSelectionRef.current('UP');
      } else if (e.key === 'ArrowRight' || e.key === 'Tab') {
        e.preventDefault();
        moveSelectionRef.current('RIGHT');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveSelectionRef.current('LEFT');
      }
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, true);
    };
  }, [readCellText, setActiveCell, setSelectionRange, templateMode]);

  // Tocar una celda: 1 toque selecciona; doble toque rápido abre teclado en la barra fx
  const handleSelectCell = (col: string, sheetRowNum: number) => {
    soundEffects.primeAudio({ skipWarmupUtterance: true });

    if (isEditorDirty) {
      commitCellValue(activeCell.col, activeCell.row, editorText, false);
    }

    const val = readCellText(col, sheetRowNum);
    setActiveCell({ col, row: sheetRowNum, val });
    setSelectionRange({
      startCol: col,
      startRow: sheetRowNum,
      endCol: col,
      endRow: sheetRowNum
    });
    setEditorText(val);
    setIsEditorDirty(false);
    broadcastActiveCell(col, sheetRowNum);

    const tapKey = `${col}-${sheetRowNum}`;
    const now = Date.now();
    if (lastTapRef.current.key === tapKey && now - lastTapRef.current.at < 360) {
      lastTapRef.current = { key: '', at: 0 };
      formulaInputRef.current?.focus();
    } else {
      lastTapRef.current = { key: tapKey, at: now };
    }
  };

  // Saltar a la primera fila vacía en la columna de escaneo (Col D en COTEJO, Col A en WR_LOOKUP)
  const handleJumpToNextEmpty = () => {
    if (filterMode !== 'all') {
      setFilterMode('all');
    }
    let targetRowNum = sheetRows.length + 2;
    for (let i = 0; i < sheetRows.length; i++) {
      const r = sheetRows[i];
      const scanVal = isWrLookupMode ? r.codigoWarehouse : r.codigoEscaneado;
      if (!scanVal || !scanVal.trim()) {
        targetRowNum = i + 2;
        break;
      }
    }
    setActiveCell({ col: scanColLetter, row: targetRowNum, val: '' });
    setSelectionRange({
      startCol: scanColLetter,
      startRow: targetRowNum,
      endCol: scanColLetter,
      endRow: targetRowNum
    });
    setEditorText('');
    setIsEditorDirty(false);
    broadcastActiveCell(scanColLetter, targetRowNum);

    requestAnimationFrame(() => {
      scrollToCell(scanColLetter, targetRowNum);
    });
  };

  // Virtualización vertical
  const totalDisplayRows = displayRows.length;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const endIdx = Math.min(
    totalDisplayRows,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS
  );
  const topSpacerHeight = startIdx * ROW_HEIGHT;
  const bottomSpacerHeight = Math.max(0, (totalDisplayRows - endIdx) * ROW_HEIGHT);
  const activeHeaders = isWrLookupMode ? WR_LOOKUP_HEADERS : COTEJO_HEADERS;

  const isReadOnlyComputedCol =
    !isBlankMode &&
    isWrLookupMode &&
    activeCell.col !== 'A' &&
    SPREADSHEET_COLUMNS.indexOf(activeCell.col as (typeof SPREADSHEET_COLUMNS)[number]) < 6;

  const isScanningBurst = Boolean(scanPreview);
  const scanTargetMeta = resolveMobileScanTarget(activeCell.col, activeCell.row, templateMode);
  const minEditableRow = isBlankMode ? 1 : 2;

  return (
    <div className="msheet-root">
      {/* Barra de filtros rápidos + Ir a siguiente vacío (solo Cotejo y Consulta WR) */}
      {!isBlankMode && (
        <div className="msheet-filter-bar">
          <div className="msheet-filter-chips" role="tablist" aria-label="Filtrar filas">
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className={`msheet-chip ${filterMode === 'all' ? 'is-active' : ''}`}
              onClick={() => {
                setFilterMode('all');
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
            >
              Todos <span>{filterCounts.all}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'found'}
              className={`msheet-chip is-found ${filterMode === 'found' ? 'is-active' : ''}`}
              onClick={() => {
                setFilterMode('found');
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
            >
              Encontrados <span>{filterCounts.found}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'not_found'}
              className={`msheet-chip is-not-found ${filterMode === 'not_found' ? 'is-active' : ''}`}
              onClick={() => {
                setFilterMode('not_found');
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
            >
              No enc. <span>{filterCounts.notFound}</span>
            </button>
            {!isWrLookupMode && (
              <button
                type="button"
                role="tab"
                aria-selected={filterMode === 'pending'}
                className={`msheet-chip is-pending ${filterMode === 'pending' ? 'is-active' : ''}`}
                onClick={() => {
                  setFilterMode('pending');
                  if (scrollRef.current) scrollRef.current.scrollTop = 0;
                }}
              >
                Pendientes <span>{filterCounts.pending}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            className={`msheet-search-toggle ${isSearchOpen || normalizedQuery ? 'is-active' : ''}`}
            onClick={() => {
              if (isSearchOpen) {
                setIsSearchOpen(false);
                setSearchQuery('');
              } else {
                setIsSearchOpen(true);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }
            }}
            aria-label={isSearchOpen ? 'Cerrar búsqueda' : 'Buscar en la hoja'}
            title="Buscar WR, TIB o Nombre"
          >
            <Search size={14} />
          </button>

          <button
            type="button"
            className="msheet-jump-btn"
            onClick={() => {
              if (normalizedQuery) {
                setSearchQuery('');
                setIsSearchOpen(false);
              }
              handleJumpToNextEmpty();
            }}
            title={`Ir a siguiente celda vacía en Columna ${scanColLetter}`}
          >
            <ArrowDownToLine size={14} />
            <span>Vacío</span>
          </button>
        </div>
      )}

      {/* Barra de búsqueda móvil desplegable (0px cuando está cerrada) */}
      {isSearchOpen && (
        <div className="msheet-search-row">
          <Search size={14} className="msheet-search-row__icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            className="msheet-search-row__input"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (scrollRef.current) scrollRef.current.scrollTop = 0;
            }}
            placeholder="Buscar WR, TIB o nombre..."
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {normalizedQuery && (
            <span className="msheet-search-row__count">{totalDisplayRows}</span>
          )}
          <button
            type="button"
            className="msheet-search-row__close"
            onClick={() => {
              setSearchQuery('');
              setIsSearchOpen(false);
            }}
            aria-label="Cerrar búsqueda"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Barra de edición fx compatible con Android e iOS + soporte de pistola (Espacio/Enter/ráfaga) + botones ↑↓ */}
      <form
        className="msheet-fx-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (fxBurstTimerRef.current) {
            clearTimeout(fxBurstTimerRef.current);
            fxBurstTimerRef.current = null;
          }
          resetBurstStreak(fxBurstTrackerRef.current);
          if (isReadOnlyComputedCol) return;
          commitCellValue(activeCell.col, activeCell.row, editorText, 'DOWN');
        }}
      >
        <span
          className={`msheet-fx-cell-ref ${isScanningBurst ? 'is-scanning' : 'is-armed'}`}
          title={
            scanTargetMeta.redirectedFromReadOnly
              ? `Pistola lista: redirige a ${scanTargetMeta.targetCol}${scanTargetMeta.targetRow}`
              : `Pistola lista en celda ${activeCell.col}${activeCell.row} (baja 1 fila al escanear)`
          }
        >
          <span className="msheet-fx-armed-dot" aria-hidden="true" />
          <span>
            {activeCell.col}
            {activeCell.row}
          </span>
        </span>
        <input
          ref={formulaInputRef}
          type="text"
          className="msheet-fx-input"
          value={editorText}
          readOnly={isReadOnlyComputedCol}
          enterKeyHint="next"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onFocus={() => {
            soundEffects.primeAudio({ skipWarmupUtterance: true });
            resetBurstStreak(fxBurstTrackerRef.current);
          }}
          onKeyDown={(e) => {
            const now = performance.now();
            if (shouldAbsorbTrailingTerminator(fxBurstTrackerRef.current, e.key, now)) {
              e.preventDefault();
              return;
            }
            if (
              !isReadOnlyComputedCol &&
              e.key === ' ' &&
              shouldCommitOnSpace(fxBurstTrackerRef.current, editorText, now)
            ) {
              e.preventDefault();
              if (fxBurstTimerRef.current) {
                clearTimeout(fxBurstTimerRef.current);
                fxBurstTimerRef.current = null;
              }
              resetBurstStreak(fxBurstTrackerRef.current);
              commitCellValue(activeCell.col, activeCell.row, editorText, 'DOWN');
              formulaInputRef.current?.blur();
              return;
            }
            if (e.key === 'Enter' && !isReadOnlyComputedCol) {
              e.preventDefault();
              if (fxBurstTimerRef.current) {
                clearTimeout(fxBurstTimerRef.current);
                fxBurstTimerRef.current = null;
              }
              resetBurstStreak(fxBurstTrackerRef.current);
              commitCellValue(activeCell.col, activeCell.row, editorText, 'DOWN');
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              moveSelection('DOWN');
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              moveSelection('UP');
            }
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            const prevLen = editorText.length;
            setEditorText(nextVal);
            setIsEditorDirty(true);

            // Detectar ráfaga rápida de pistola dentro de fx (solo cuando inserta 1 caracter)
            if (nextVal.length === prevLen + 1) {
              const now = performance.now();
              recordPrintableKey(fxBurstTrackerRef.current, now);
              if (fxBurstTimerRef.current) {
                clearTimeout(fxBurstTimerRef.current);
                fxBurstTimerRef.current = null;
              }
              if (!isReadOnlyComputedCol && shouldScheduleAutoBurstCommit(fxBurstTrackerRef.current)) {
                const capturedCol = activeCell.col;
                const capturedRow = activeCell.row;
                fxBurstTimerRef.current = setTimeout(() => {
                  fxBurstTimerRef.current = null;
                  markAutoCommit(fxBurstTrackerRef.current, performance.now());
                  commitCellValueRef.current(capturedCol, capturedRow, nextVal, 'DOWN');
                  formulaInputRef.current?.blur();
                }, BURST_AUTO_COMMIT_DELAY_MS);
              }
            } else {
              resetBurstStreak(fxBurstTrackerRef.current);
              if (fxBurstTimerRef.current) {
                clearTimeout(fxBurstTimerRef.current);
                fxBurstTimerRef.current = null;
              }
            }
          }}
          onBlur={() => {
            if (fxBurstTimerRef.current) {
              clearTimeout(fxBurstTimerRef.current);
              fxBurstTimerRef.current = null;
            }
            resetBurstStreak(fxBurstTrackerRef.current);
            if (isEditorDirty && !isReadOnlyComputedCol) {
              commitCellValue(activeCell.col, activeCell.row, editorText, 'NONE');
            }
          }}
          placeholder={
            isReadOnlyComputedCol
              ? 'Pistolea para ir a Col A (BD automática)'
              : `Pistolear o editar ${activeCell.col}${activeCell.row}...`
          }
        />

        <div className="msheet-fx-nav-group" aria-label="Mover fila">
          <button
            type="button"
            className="msheet-fx-btn is-nav"
            onClick={() => moveSelection('UP')}
            disabled={activeCell.row <= minEditableRow}
            aria-label="Subir una celda"
            title="Subir una fila"
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            className="msheet-fx-btn is-nav"
            onClick={() => moveSelection('DOWN')}
            aria-label="Bajar una celda"
            title="Bajar una fila"
          >
            <ChevronDown size={15} />
          </button>
        </div>

        {!isReadOnlyComputedCol && (
          <>
            {editorText && (
              <button
                type="button"
                className="msheet-fx-btn is-clear"
                onClick={() => {
                  setEditorText('');
                  commitCellValue(activeCell.col, activeCell.row, '', 'NONE');
                }}
                aria-label="Borrar celda"
                title="Borrar contenido de la celda"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button
              type="submit"
              className={`msheet-fx-btn is-save ${isEditorDirty ? 'is-dirty' : ''}`}
              aria-label="Guardar y bajar celda"
              title="Guardar y bajar 1 fila"
            >
              <Check size={16} />
            </button>
          </>
        )}
      </form>

      {/* Avisos de conectividad / cola offline / sincronización */}
      {offlineSync && !offlineSync.isOnline && (
        <div role="status" className="msheet-offline-banner">
          <span>
            {offlineSync.pendingCount > 0
              ? `Sin internet · ${offlineSync.pendingCount} pendiente(s) en este celular`
              : 'Sin internet · Modo local activo (bip, voz y cruce activos)'}
          </span>
        </div>
      )}
      {(!offlineSync || offlineSync.isOnline) && (syncError || offlineSync?.lastSyncError) && (
        <div role="alert" className="msheet-sync-error">
          <span>{syncError || offlineSync?.lastSyncError}</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {offlineSync && offlineSync.pendingCount > 0 && (
              <button
                type="button"
                className="msheet-retry-btn"
                onClick={() => offlineSync.retryNow()}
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
              aria-label="Cerrar error"
            >
              ×
            </button>
          </div>
        </div>
      )}
      {(!offlineSync || offlineSync.isOnline) &&
        !(syncError || offlineSync?.lastSyncError) &&
        (isLoadingItems || isSyncingCloud || Boolean(offlineSync?.isSyncing) || (offlineSync?.pendingCount ?? 0) > 0) && (
          <div className="msheet-sync-pill">
            {isSyncingCloud || offlineSync?.isSyncing
              ? offlineSync && offlineSync.pendingCount > 0
                ? `Sincronizando (${offlineSync.pendingCount})...`
                : 'Guardando...'
              : offlineSync && offlineSync.pendingCount > 0
              ? `${offlineSync.pendingCount} pendiente(s)...`
              : 'Cargando hoja...'}
          </div>
        )}

      {/* Grilla táctil nativa 100% scrollable en X e Y con inercia nativa de iOS/Android */}
      <div className="msheet-grid-scroll" ref={scrollRef}>
        <table className="msheet-table">
          <colgroup>
            <col style={{ width: '42px' }} />
            {visibleColumns.map((col) => (
              <col key={`colw-${col}`} style={{ width: `${getMobileColWidth(col, templateMode)}px` }} />
            ))}
          </colgroup>

          <thead>
            <tr className="msheet-letters-row">
              <th className="msheet-corner-th">◰</th>
              {visibleColumns.map((col) => (
                <th
                  key={`hdr-letter-${col}`}
                  className={`msheet-col-letter-th ${activeCell.col === col ? 'is-col-active' : ''}`}
                >
                  {col}
                </th>
              ))}
            </tr>

            {!isBlankMode && (
              <tr className="msheet-titles-row">
                <th className="msheet-rownum-th is-header-row">1</th>
                {visibleColumns.map((col, idx) => (
                  <th key={`hdr-title-${col}`} className="msheet-col-title-th">
                    {idx < activeHeaders.length ? activeHeaders[idx] : ''}
                  </th>
                ))}
              </tr>
            )}
          </thead>

          <tbody>
            {totalDisplayRows === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="msheet-empty-filter">
                  No hay filas en este filtro. Toca <strong>Todos</strong> para ver toda la hoja.
                </td>
              </tr>
            ) : (
              <>
                {topSpacerHeight > 0 && (
                  <tr aria-hidden="true" style={{ height: `${topSpacerHeight}px` }}>
                    <td colSpan={visibleColumns.length + 1} className="msheet-spacer-td" />
                  </tr>
                )}

                {displayRows.slice(startIdx, endIdx).map((entry) => {
                  const r = entry.rowData;
                  const rowNum = entry.sheetRowNum;
                  const isRowActive = activeCell.row === rowNum;

                  return (
                    <tr
                      key={`mrow-${rowNum}`}
                      className={`msheet-tr ${isRowActive ? 'is-row-active' : ''}`}
                      style={{ height: `${ROW_HEIGHT}px` }}
                    >
                      <td className={`msheet-rownum-td ${isRowActive ? 'is-row-active' : ''}`}>
                        {rowNum}
                      </td>

                      {visibleColumns.map((col, colIdx) => {
                        let cellVal = '';
                        let cellTone = '';

                        if (isBlankMode || colIdx >= 6) {
                          cellVal = extraCells[`${col}-${rowNum}`] || '';
                        } else if (r) {
                          if (isWrLookupMode) {
                            const isFound = r.estado === 'ENCONTRADO';
                            const isNotFound = r.estado === 'NO ENCONTRADO';
                            if (col === 'A') {
                              cellVal = r.codigoWarehouse || '';
                              cellTone = isFound ? 'is-scan-found' : isNotFound ? 'is-scan-not-found' : '';
                            } else if (col === 'B') {
                              cellVal = r.nombre || '';
                              cellTone = isFound ? 'is-manifest-found' : isNotFound ? 'is-scan-not-found' : '';
                            } else if (col === 'C') {
                              cellVal = r.codigoTib || '';
                              cellTone = isFound ? 'is-tib' : '';
                            } else if (col === 'D') {
                              cellVal = r.pesoKg || '';
                            } else if (col === 'E') {
                              cellVal = r.ubicacion || '';
                              cellTone = isFound ? 'is-manifest-found' : '';
                            } else if (col === 'F') {
                              cellVal = r.estadoAmexLabel || '';
                              cellTone = isFound ? 'is-scan-found' : isNotFound ? 'is-scan-not-found' : '';
                            }
                          } else {
                            const isFound = r.estado === 'ENCONTRADO';
                            const isNotFound = r.estado === 'NO ENCONTRADO';
                            if (col === 'A') {
                              cellVal = r.nombre || '';
                            } else if (col === 'B') {
                              cellVal = r.codigoWarehouse || '';
                              cellTone = r.isManifestFound ? 'is-manifest-found' : '';
                            } else if (col === 'C') {
                              cellVal = r.codigoTib || '';
                              cellTone = r.isManifestFound ? 'is-manifest-found' : 'is-tib';
                            } else if (col === 'D') {
                              cellVal = r.codigoEscaneado || '';
                              cellTone = isFound ? 'is-scan-found' : isNotFound ? 'is-scan-not-found' : '';
                            } else if (col === 'E') {
                              cellVal = r.estado || '';
                              cellTone = isFound ? 'is-scan-found' : isNotFound ? 'is-scan-not-found' : '';
                            } else if (col === 'F') {
                              cellVal = r.nombreEscaneado || '';
                            }
                          }
                        }

                        const isSelected = isRowActive && activeCell.col === col;
                        const isScanPreviewCell =
                          Boolean(scanPreview && scanPreview.row === rowNum && scanPreview.col === col);
                        const isJustCommittedCell = justCommittedKey === `${col}-${rowNum}`;
                        const displayCellText = isScanPreviewCell ? scanPreview!.text : cellVal;

                        return (
                          <td
                            key={`mc-${rowNum}-${col}`}
                            className={`msheet-td ${cellTone} ${isSelected ? 'is-selected' : ''} ${
                              isScanPreviewCell ? 'is-scan-preview' : ''
                            } ${isJustCommittedCell ? 'is-just-committed' : ''}`}
                            onClick={() => handleSelectCell(col, rowNum)}
                          >
                            <div className="msheet-td-text">{displayCellText}</div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {bottomSpacerHeight > 0 && (
                  <tr aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }}>
                    <td colSpan={visibleColumns.length + 1} className="msheet-spacer-td" />
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
