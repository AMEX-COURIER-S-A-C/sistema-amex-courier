import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { HojaCotejo, ItemCotejo, Paquete, TipoProcesoCotejo } from '@/types';
import { soundEffects } from '@/lib/audio/soundEffects';
import writeXlsxFile from 'write-excel-file/browser';
import { sheetsService, resolveSheetTemplateMode } from '../services/sheets.service';
import { confirmDialog, alertDialog } from '@/lib/dialog';
import { SheetRow, SheetStats, SheetTemplateMode, SPREADSHEET_COLUMNS } from '../types';
import {
  extractLast6Digits,
  getCodeLookupKeys,
  getSheetLongCode,
  sanitizeScanInput,
  splitManifestCodes
} from '../utils/codeFormatters';
import {
  clearOfflineQueue,
  loadOfflineQueue,
  mergeOfflineQueueIntoItems
} from '../utils/sheetOfflineQueue';
import { pathToTab } from '@/lib/navigation/routes';
import { navigateBackOrFallback, pushAppUrl, replaceAppUrl } from '@/lib/navigation/history';
import { formatDocumentTitle, useDocumentTitle } from '@/lib/navigation/documentTitle';
import { getLimaDateString } from '@/lib/utils/limaDate';

export function formatEstadoAmexLabel(estadoAmex?: string, ubicacionActual?: string): string {
  if (estadoAmex === 'entregado' || ubicacionActual === 'Entregado') return 'ENTREGADO';
  if (estadoAmex === 'en_ruta') return 'EN RUTA';
  return 'EN ALMACÉN';
}

interface UseLiveSheetsDataProps {
  paquetes: Paquete[];
  operatorName: string;
}

export function useLiveSheetsData({ paquetes, operatorName }: UseLiveSheetsDataProps) {
  // State: Hojas & Items
  const [hojas, setHojas] = useState<HojaCotejo[]>([]);
  const [trashedHojas, setTrashedHojas] = useState<HojaCotejo[]>([]);
  const [activeLibroId, setActiveLibroId] = useState<string | null>(null);
  const [activeHojaId, setActiveHojaId] = useState<string | null>(null);
  const [items, setItems] = useState<ItemCotejo[]>([]);
  const [isLoadingSheets, setIsLoadingSheets] = useState(true);
  const [isLoadingTrash, setIsLoadingTrash] = useState(false);
  const [isLoadingItems, setIsLoadingItems] = useState(false);

  // Document Title & Starred
  const [docTitle, setDocTitle] = useState('AMEX WR');
  const [isStarred, setIsStarred] = useState(true);

  // Search filter
  const [searchInSheet, setSearchInSheet] = useState('');
  const hojasRef = useRef<HojaCotejo[]>(hojas);
  useEffect(() => {
    hojasRef.current = hojas;
  }, [hojas]);
  const initialUrlResolvedRef = useRef(false);

  // Título dinámico en la pestaña del navegador (libro abierto o galería)
  const liveSheetsTitle = useMemo(() => {
    return formatDocumentTitle({
      tab: 'live-sheets',
      detail: activeLibroId ? docTitle : null
    });
  }, [activeLibroId, docTitle]);
  useDocumentTitle(liveSheetsTitle);

  // Libros principales (Workbooks independientes para la galería / SheetsHub)
  const libros = useMemo(() => {
    return hojas.filter(h => !h.libroId);
  }, [hojas]);

  // Hojas pertenecientes ÚNICAMENTE al libro activo actual
  const activeBookSheets = useMemo(() => {
    if (!activeLibroId) return [];
    return hojas
      .filter(h => h.id === activeLibroId || h.libroId === activeLibroId)
      .sort((a, b) => new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime());
  }, [hojas, activeLibroId]);

  // Modo de plantilla activa ('BLANK' | 'COTEJO' | 'WR_LOOKUP')
  const activeTemplateMode = useMemo<SheetTemplateMode>(() => {
    const currentHoja = hojas.find(h => h.id === activeHojaId) as
      | (HojaCotejo & { templateMode?: SheetTemplateMode })
      | undefined;
    if (currentHoja) {
      return resolveSheetTemplateMode(currentHoja.tipoProceso, currentHoja.templateMode);
    }
    const rootBook = hojas.find(h => h.id === activeLibroId) as
      | (HojaCotejo & { templateMode?: SheetTemplateMode })
      | undefined;
    return resolveSheetTemplateMode(rootBook?.tipoProceso, rootBook?.templateMode);
  }, [hojas, activeHojaId, activeLibroId]);

  // Control de versiones para evitar que un fetchHojas lento sobrescriba mutaciones recientes (delete/restore)
  const mutationVersionRef = useRef(0);
  const activeLibroIdRef = useRef<string | null>(activeLibroId);
  useEffect(() => {
    activeLibroIdRef.current = activeLibroId;
  }, [activeLibroId]);

  // 1. Fetch Hojas (activas + papelera) — solo al montar o cuando se llama explícitamente
  const fetchHojas = useCallback(async () => {
    const startVersion = mutationVersionRef.current;
    try {
      setIsLoadingSheets(true);
      setIsLoadingTrash(true);
      const [active, trashed] = await Promise.all([
        sheetsService.fetchHojas(),
        sheetsService.fetchTrashedHojas().catch(err => {
          console.error('Error fetching trashed hojas:', err);
          return [] as HojaCotejo[];
        })
      ]);
      // Si hubo una mutación local mientras el fetch viajaba, descartar la respuesta obsoleta
      if (mutationVersionRef.current !== startVersion) return;

      setHojas(active);
      setTrashedHojas(trashed);
      const currentBookId = activeLibroIdRef.current;
      if (currentBookId) {
        const found = active.find(h => h.id === currentBookId);
        if (found) setDocTitle(found.titulo || 'AMEX WR');
      }
    } catch (err) {
      console.error('Error in fetchHojas:', err);
    } finally {
      setIsLoadingSheets(false);
      setIsLoadingTrash(false);
    }
  }, []);

  // 2. Fetch Items (con guard anti-carrera al cambiar rápido entre hojas)
  const fetchItemsRequestIdRef = useRef(0);
  const fetchItems = useCallback(async (hojaId: string) => {
    if (!hojaId) return;
    const reqId = ++fetchItemsRequestIdRef.current;
    try {
      setIsLoadingItems(true);
      const mappedItems = await sheetsService.fetchItems(hojaId);
      if (reqId !== fetchItemsRequestIdRef.current) return;
      const seen = new Set<string>();
      const deduped: ItemCotejo[] = [];
      for (const item of mappedItems) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          deduped.push(item);
        }
      }
      const merged = mergeOfflineQueueIntoItems(deduped, loadOfflineQueue(hojaId));
      setItems(merged);
    } catch (err: unknown) {
      if (reqId === fetchItemsRequestIdRef.current) {
        console.error('Error in fetchItems:', err instanceof Error ? err.message : err);
      }
    } finally {
      if (reqId === fetchItemsRequestIdRef.current) {
        setIsLoadingItems(false);
      }
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchHojas();
  }, [fetchHojas]);

  // Sync active sheet items
  useEffect(() => {
    if (activeHojaId) {
      fetchItems(activeHojaId);
    }
  }, [activeHojaId, fetchItems]);

  // Sync active workbook title
  useEffect(() => {
    if (activeLibroId) {
      const activeBook = hojas.find(h => h.id === activeLibroId);
      if (activeBook) {
        setDocTitle(activeBook.titulo || 'AMEX WR');
      }
    }
  }, [activeLibroId, hojas]);

  // Sincronización inicial con URL limpia (/amex-excel/d/...) o Hash legado (#d/...)
  useEffect(() => {
    if (typeof window === 'undefined' || initialUrlResolvedRef.current) return;

    let targetCode: string | null = null;

    if (window.location.pathname.startsWith('/amex-excel/d/')) {
      targetCode = window.location.pathname.replace('/amex-excel/d/', '').trim();
    } else if (window.location.hash && window.location.hash.startsWith('#d/')) {
      targetCode = window.location.hash.replace('#d/', '').trim();
    }

    if (targetCode) {
      targetCode = targetCode.split('/')[0].split('?')[0].split('#')[0].trim();
    }

    if (!targetCode) {
      initialUrlResolvedRef.current = true;
      return;
    }

    if (hojas.length > 0) {
      initialUrlResolvedRef.current = true;
      const found = hojas.find(h => getSheetLongCode(h.id) === targetCode || h.id === targetCode);
      if (found) {
        const rootId = found.libroId || found.id;
        setActiveLibroId(rootId);
        setActiveHojaId(found.id);
        const rootBook = hojas.find(h => h.id === rootId);
        if (rootBook) setDocTitle(rootBook.titulo || 'AMEX WR');
      }
    }
  }, [hojas]);

  // Navegación Atrás / Adelante del navegador dentro de AMEX Excel (/amex-excel ↔ /amex-excel/d/:code)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      const { tab, sheetCode } = pathToTab(window.location.pathname);
      if (tab !== 'live-sheets') return;

      if (!sheetCode) {
        setActiveLibroId(null);
        setActiveHojaId(null);
        return;
      }

      const cleanCode = sheetCode.split('/')[0].split('?')[0].split('#')[0].trim();
      const found = hojasRef.current.find(
        h => getSheetLongCode(h.id) === cleanCode || h.id === cleanCode
      );
      if (found) {
        const rootId = found.libroId || found.id;
        setActiveLibroId(rootId);
        setActiveHojaId(found.id);
        const rootBook = hojasRef.current.find(h => h.id === rootId);
        if (rootBook) setDocTitle(rootBook.titulo || 'AMEX WR');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Mapa de nombre de consignatario heredado hacia abajo para grupos de paquetes de un mismo cliente
  const inheritedConsignees = useMemo(() => {
    const map = new Map<string, string>();
    let currentGroupConsignee = '';

    items.forEach((it, idx) => {
      const rawName = (it.consignatario || '').trim();
      const hasWr = !!(it.codigoWr || '').trim();

      if (rawName && rawName !== '[NOMBRE]') {
        currentGroupConsignee = rawName;
      } else if (!hasWr && !rawName) {
        // Fila completamente vacía rompe el grupo
        currentGroupConsignee = '';
      }

      const key = it.id || `idx-${idx}`;
      map.set(key, rawName && rawName !== '[NOMBRE]' ? rawName : hasWr ? currentGroupConsignee : '');
    });

    return map;
  }, [items]);

  // Códigos escaneados en columna D
  const allScannedCodes = useMemo(() => {
    const set = new Set<string>();
    items.forEach(it => {
      if (it.tracking) {
        for (const key of getCodeLookupKeys(it.tracking)) {
          set.add(key);
        }
      }
    });
    return set;
  }, [items]);

  // Índice O(1) de paquetes por código WR / dígitos para búsquedas instantáneas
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

  // Índice O(1) del manifiesto de la hoja actual (con nombre heredado de grupo en Columna A y soporte multi-WR)
  const manifestByCodeMap = useMemo(() => {
    const map = new Map<string, ItemCotejo>();
    items.forEach((m, idx) => {
      const wrTokens = splitManifestCodes(m.codigoWr);
      // Solo filas con Columna B (codigo_wr) válida pertenecen al manifiesto de cotejo
      if (wrTokens.length === 0) return;
      const mTib = sanitizeScanInput(m.casillero);

      const inheritedName =
        inheritedConsignees.get(m.id || `idx-${idx}`) ||
        m.consignatario ||
        '';
      const resolvedItem: ItemCotejo =
        inheritedName && (!m.consignatario || m.consignatario === '[NOMBRE]')
          ? { ...m, consignatario: inheritedName }
          : m;

      for (const token of wrTokens) {
        for (const key of getCodeLookupKeys(token)) {
          if (!map.has(key)) map.set(key, resolvedItem);
        }
      }
      if (mTib) {
        for (const key of getCodeLookupKeys(mTib)) {
          if (!map.has(key)) map.set(key, resolvedItem);
        }
      }
    });
    return map;
  }, [items, inheritedConsignees]);

  // Comprobar coincidencia con manifiesto en O(1) (incluyendo herencia de nombre de grupo en Columna A)
  const checkCodeInManifest = useCallback(
    (scannedText: string): ItemCotejo | undefined => {
      const lookupKeys = getCodeLookupKeys(scannedText);
      for (const key of lookupKeys) {
        const found = manifestByCodeMap.get(key);
        if (found) return found;
      }
      return undefined;
    },
    [manifestByCodeMap]
  );

  // Transformar ítems en filas 1:1 exactas según la plantilla activa
  const sheetRows = useMemo(() => {
    if (activeTemplateMode === 'BLANK') {
      return [];
    }

    const rows: SheetRow[] = [];
    const seenRowIds = new Set<string>();

    if (activeTemplateMode === 'WR_LOOKUP') {
      items.forEach((it, idx) => {
        const cleanWr = sanitizeScanInput(it.codigoWr);
        let dbPkg: Paquete | undefined;
        if (cleanWr) {
          for (const key of getCodeLookupKeys(cleanWr)) {
            const found = paquetesByWrMap.get(key);
            if (found) {
              dbPkg = found;
              break;
            }
          }
        }

        const baseId = it.id || `item-${idx}`;
        const uniqueRowId = seenRowIds.has(baseId) ? `${baseId}-${idx}` : baseId;
        seenRowIds.add(uniqueRowId);

        if (dbPkg) {
          const loc =
            dbPkg.posicionEstante ||
            (dbPkg.anaquel && dbPkg.piso ? `${dbPkg.anaquel}-${dbPkg.piso}` : dbPkg.anaquel) ||
            it.posicionEstante ||
            '—';
          const statusLabel = formatEstadoAmexLabel(dbPkg.estadoAmex, dbPkg.ubicacionActual);
          rows.push({
            id: uniqueRowId,
            codigoWarehouse: dbPkg.numeroReciboBodega.toUpperCase(),
            nombre: (dbPkg.nombreConsignatario || it.consignatario || 'CLIENTE AMEX').trim(),
            codigoTib: (dbPkg.tracking || it.tracking || '—').trim(),
            pesoKg:
              dbPkg.pesoKg !== undefined && dbPkg.pesoKg !== null
                ? String(dbPkg.pesoKg)
                : it.pesoKg
                ? String(it.pesoKg)
                : '0',
            ubicacion: loc,
            estadoAmexLabel: statusLabel,
            codigoEscaneado: (dbPkg.tracking || it.tracking || '').trim(),
            estado: 'ENCONTRADO',
            nombreEscaneado: statusLabel,
            isManifestFound: true,
            itemRef: it,
            rawIndex: idx
          });
        } else if (cleanWr) {
          rows.push({
            id: uniqueRowId,
            codigoWarehouse: cleanWr,
            nombre:
              it.consignatario && it.consignatario !== '[NOMBRE]'
                ? it.consignatario
                : 'NO ENCONTRADO EN BD',
            codigoTib: it.tracking || '—',
            pesoKg: it.pesoKg ? String(it.pesoKg) : '—',
            ubicacion: it.posicionEstante && it.posicionEstante !== 'REC' ? it.posicionEstante : '—',
            estadoAmexLabel: it.notas || 'NO REGISTRADO',
            codigoEscaneado: '',
            estado: 'NO ENCONTRADO',
            nombreEscaneado: it.notas || 'NO REGISTRADO',
            isManifestFound: false,
            itemRef: it,
            rawIndex: idx
          });
        } else {
          rows.push({
            id: uniqueRowId,
            codigoWarehouse: '',
            nombre: '',
            codigoTib: '',
            pesoKg: '',
            ubicacion: '',
            estadoAmexLabel: '',
            codigoEscaneado: '',
            estado: '',
            nombreEscaneado: '',
            isManifestFound: false,
            itemRef: it,
            rawIndex: idx
          });
        }
      });

      return rows;
    }

    items.forEach((it, idx) => {
      const consignee = (it.consignatario || '').trim();
      const effectiveGroupConsignee = inheritedConsignees.get(it.id || `idx-${idx}`) || consignee;

      const wrTokens = splitManifestCodes(it.codigoWr);
      const hasWr = wrTokens.length > 0;
      const tibUpper = hasWr ? sanitizeScanInput(it.casillero) : '';
      const rowKeys = hasWr
        ? [
            ...wrTokens.flatMap(t => getCodeLookupKeys(t)),
            ...(tibUpper ? getCodeLookupKeys(tibUpper) : [])
          ]
        : [];

      const isManifestFound = hasWr && rowKeys.some(k => allScannedCodes.has(k));

      let displayEstado: 'ENCONTRADO' | 'NO ENCONTRADO' | 'PENDIENTE' | '' = '';
      const scannedCode = (it.tracking || '').trim();
      let scannedName = (it.notas || '').trim();

      if (scannedCode) {
        // 1. Buscar coincidencia únicamente en el manifiesto de la hoja actual (con nombre heredado de grupo en Columna A)
        const manifestMatch = checkCodeInManifest(scannedCode);

        // 2. Resolver el nombre correspondiente exclusivamente desde la Columna A de la fila encontrada en la hoja
        const relatedName =
          manifestMatch && manifestMatch.consignatario && manifestMatch.consignatario !== '[NOMBRE]'
            ? manifestMatch.consignatario.trim()
            : '';

        if (manifestMatch) {
          displayEstado = 'ENCONTRADO';
          scannedName = relatedName || 'CLIENTE AMEX';
        } else {
          displayEstado = 'NO ENCONTRADO';
          scannedName = 'NO ASIGNADO';
        }
      }

      const tib = extractLast6Digits(it.codigoWr) || it.casillero || '';
      const prevEffective =
        idx > 0 ? inheritedConsignees.get(items[idx - 1]?.id || `idx-${idx - 1}`) || '' : '';
      const nextEffective =
        idx < items.length - 1 ? inheritedConsignees.get(items[idx + 1]?.id || `idx-${idx + 1}`) || '' : '';

      const isGroupStart = (idx === 0 || prevEffective !== effectiveGroupConsignee) && !!effectiveGroupConsignee;
      const isGroupEnd = (idx === items.length - 1 || nextEffective !== effectiveGroupConsignee) && !!effectiveGroupConsignee;

      const baseId = it.id || `item-${idx}`;
      const uniqueRowId = seenRowIds.has(baseId) ? `${baseId}-${idx}` : baseId;
      seenRowIds.add(uniqueRowId);

      rows.push({
        id: uniqueRowId,
        nombre: consignee,
        codigoWarehouse: it.codigoWr || '',
        codigoTib: tib,
        codigoEscaneado: scannedCode,
        estado: displayEstado,
        nombreEscaneado: scannedName,
        isGroupStart,
        isGroupEnd,
        isManifestFound: !!isManifestFound,
        itemRef: it,
        rawIndex: idx
      });
    });

    return rows;
  }, [activeTemplateMode, allScannedCodes, checkCodeInManifest, inheritedConsignees, items, paquetesByWrMap]);

  // Filtrado de filas
  const visibleRows = useMemo(() => {
    if (!searchInSheet.trim()) return sheetRows;
    const q = searchInSheet.toLowerCase().trim();
    return sheetRows.filter(
      r =>
        r.nombre.toLowerCase().includes(q) ||
        r.codigoWarehouse.toLowerCase().includes(q) ||
        r.codigoTib.toLowerCase().includes(q) ||
        r.codigoEscaneado.toLowerCase().includes(q) ||
        r.estado.toLowerCase().includes(q) ||
        r.nombreEscaneado.toLowerCase().includes(q)
    );
  }, [sheetRows, searchInSheet]);

  // Estadísticas
  const stats: SheetStats = useMemo(() => {
    if (activeTemplateMode === 'BLANK') {
      return { total: 0, encontrados: 0, noEncontrados: 0, pendientes: 0, progreso: 0 };
    }

    if (activeTemplateMode === 'WR_LOOKUP') {
      const filled = sheetRows.filter(r => !!r.codigoWarehouse);
      const total = filled.length;
      const encontrados = filled.filter(r => r.estado === 'ENCONTRADO').length;
      const noEncontrados = filled.filter(r => r.estado === 'NO ENCONTRADO').length;
      const progreso = total > 0 ? Math.round((encontrados / total) * 100) : 0;
      return { total, encontrados, noEncontrados, pendientes: 0, progreso };
    }

    const total = items.filter(i => !!i.codigoWr).length;
    const manifestEncontrados = items.filter(i => {
      if (!i.codigoWr) return false;
      const keys = [
        ...splitManifestCodes(i.codigoWr).flatMap(t => getCodeLookupKeys(t)),
        ...(i.casillero ? getCodeLookupKeys(i.casillero) : [])
      ];
      return keys.some(k => allScannedCodes.has(k));
    }).length;

    const noEncontrados = items.filter(i => i.tracking && i.estado === 'NO_LISTADO').length;
    const pendientes = Math.max(0, total - manifestEncontrados);
    const progreso = total > 0 ? Math.round((manifestEncontrados / total) * 100) : 0;
    return { total, encontrados: manifestEncontrados, noEncontrados, pendientes, progreso };
  }, [activeTemplateMode, allScannedCodes, items, sheetRows]);

  // Operaciones de negocio
  const handleLoadFromDatabase = async () => {
    if (!activeHojaId || paquetes.length === 0) return;

    const existingCodes = new Set(items.map(i => (i.codigoWr || '').toUpperCase()));
    const unaddedPackages = paquetes.filter(p => p.numeroReciboBodega && !existingCodes.has(p.numeroReciboBodega.toUpperCase()));

    if (unaddedPackages.length === 0) {
      await alertDialog({
        title: 'Paquetes en hoja',
        message: 'Todos los paquetes existentes ya se encuentran en la hoja.',
        variant: 'info'
      });
      return;
    }

    const rowsToInsert = unaddedPackages.map((p, idx) => ({
      hoja_id: activeHojaId,
      codigo_wr: p.numeroReciboBodega.toUpperCase(),
      casillero: extractLast6Digits(p.numeroReciboBodega),
      consignatario: p.nombreConsignatario || '',
      peso_kg: p.pesoKg || 0,
      posicion_estante: p.posicionEstante || 'OFI',
      notas: '',
      estado: 'PENDIENTE',
      veces_escaneado: 0,
      orden: items.length + idx + 1
    }));

    try {
      const data = await sheetsService.insertItems(rowsToInsert);
      if (data && data.length > 0) {
        soundEffects.playBulkLoaded();
        fetchItems(activeHojaId);
      }
    } catch (err) {
      console.error('Error loading packages into sheet:', err);
    }
  };

  const handleExportExcel = () => {
    const fileName = `${docTitle.replace(/[^a-zA-Z0-9_-]/g, '_')}_${getLimaDateString()}.xlsx`;

    if (activeTemplateMode === 'BLANK') {
      const currentHoja = hojas.find(h => h.id === activeHojaId) as
        | (HojaCotejo & { extraCells?: Record<string, string> })
        | undefined;
      const cells = currentHoja?.extraCells || {};
      const entries = Object.entries(cells).filter(([, v]) => v && String(v).trim() !== '');
      if (entries.length === 0) return;

      let maxRow = 1;
      let maxCol = 0;
      for (const [k] of entries) {
        const [colLetter, rowStr] = k.split('-');
        const cIdx = SPREADSHEET_COLUMNS.indexOf(colLetter as any);
        const rNum = Number(rowStr);
        if (cIdx > maxCol) maxCol = cIdx;
        if (rNum > maxRow) maxRow = rNum;
      }

      const colKeys = SPREADSHEET_COLUMNS.slice(0, maxCol + 1);
      const exportData: Array<Record<string, string>> = [];
      for (let r = 1; r <= maxRow; r++) {
        const rowObj: Record<string, string> = {};
        for (const col of colKeys) {
          rowObj[col] = cells[`${col}-${r}`] || '';
        }
        exportData.push(rowObj);
      }

      const columns = colKeys.map(key => ({
        header: { value: key, fontWeight: 'bold' as const },
        cell: (row: Record<string, string>) => ({ value: row[key] ?? '' }),
        width: 16
      }));
      void writeXlsxFile(exportData, { sheet: docTitle || 'Hoja 1', columns }).toFile(fileName);
      return;
    }

    if (sheetRows.length === 0) return;

    if (activeTemplateMode === 'WR_LOOKUP') {
      const exportData = sheetRows
        .filter(r => !!r.codigoWarehouse)
        .map((r, idx) => ({
          '#': idx + 1,
          'CODIGO WR': r.codigoWarehouse,
          'NOMBRE CLIENTE': r.nombre,
          'TRACKING': r.codigoTib,
          'PESO (KG)': r.pesoKg || '',
          'UBICACIÓN': r.ubicacion || '',
          'ESTADO AMEX': r.estadoAmexLabel || ''
        }));

      if (exportData.length === 0) return;

      const columns = Object.keys(exportData[0]).map(key => ({
        header: { value: key, fontWeight: 'bold' as const },
        cell: (row: Record<string, string | number>) => ({ value: row[key] ?? '' }),
        width: Math.min(Math.max(key.length + 4, 14), 32)
      }));
      void writeXlsxFile(exportData, { sheet: docTitle || 'Escáner WR', columns }).toFile(fileName);
      return;
    }

    const exportData = sheetRows
      .filter(r => !r.isSeparator)
      .map((r, idx) => ({
        '#': idx + 1,
        'NOMBRE': r.nombre,
        'CODIGO WAREHOUSE': r.codigoWarehouse,
        'CODIGO TIB': r.codigoTib,
        'CODIGO ESCANEADO': r.codigoEscaneado,
        'ESTADO': r.estado,
        'NOMBRE ESCANEADO': r.nombreEscaneado
      }));

    if (exportData.length === 0) return;

    const columns = Object.keys(exportData[0]).map((key) => ({
      header: { value: key, fontWeight: 'bold' as const },
      cell: (row: Record<string, string | number>) => ({ value: row[key] ?? '' }),
      width: Math.min(Math.max(key.length + 4, 14), 32)
    }));
    void writeXlsxFile(exportData, { sheet: docTitle || 'AMEX WR', columns }).toFile(fileName);
  };

  const handleResetScans = async () => {
    if (!activeHojaId) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await alertDialog({
        title: 'Sin conexión a internet',
        message: 'Conéctate a internet antes de reiniciar o limpiar los escaneos de la hoja.',
        variant: 'info'
      });
      return;
    }

    if (activeTemplateMode === 'WR_LOOKUP') {
      const confirmed = await confirmDialog({
        title: 'Limpiar escaneos WR',
        message: '¿Seguro que deseas limpiar todos los códigos WR consultados en esta hoja?',
        confirmText: 'Sí, limpiar hoja',
        variant: 'warning'
      });
      if (!confirmed) return;

      // Confirmar borrado en BD ANTES de limpiar la cola offline y estado local (evita pérdida ante error de red)
      try {
        await sheetsService.snapshotAndClearAllItems(activeHojaId, {
          titulo: docTitle || 'Hoja WR Lookup',
          operatorName,
          motivo: 'Limpieza de códigos WR en hoja WR_LOOKUP'
        });
        clearOfflineQueue(activeHojaId);
        setItems([]);
      } catch (err) {
        console.error('Error clearing WR lookup items:', err);
        await alertDialog({
          title: 'Error al limpiar hoja',
          message: 'No se pudo limpiar la hoja en el servidor. Tus datos locales se conservaron intactos.',
          variant: 'danger'
        });
      }
      return;
    }

    const confirmed = await confirmDialog({
      title: 'Reiniciar cotejo',
      message: '¿Seguro que deseas reiniciar el cotejo? Los códigos escaneados en la Columna D se borrarán y volverán a PENDIENTE.',
      confirmText: 'Sí, reiniciar cotejo',
      variant: 'warning'
    });
    if (!confirmed) {
      return;
    }

    try {
      await sheetsService.resetScans(activeHojaId);
      clearOfflineQueue(activeHojaId);
      setItems(prev =>
        prev.map(i => ({
          ...i,
          estado: 'PENDIENTE',
          tracking: '',
          notas: '',
          escaneadoEn: undefined,
          escaneadoPor: undefined,
          vecesEscaneado: 0
        }))
      );
    } catch (err) {
      console.error('Error resetting scans:', err);
      await alertDialog({
        title: 'Error al reiniciar cotejo',
        message: 'No se pudo reiniciar en el servidor. Tus escaneos locales se conservaron intactos.',
        variant: 'danger'
      });
    }
  };

  const handleSyncToMainPackages = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await alertDialog({
        title: 'Sin conexión a internet',
        message: 'Tus escaneos están seguros en este dispositivo. Espera a que vuelva la red para sincronizar con el inventario central de Lince.',
        variant: 'info'
      });
      return;
    }

    const scannedItems = items.filter(i => i.estado === 'ESCANEADO' || (i.tracking && checkCodeInManifest(i.tracking)));
    if (scannedItems.length === 0) {
      await alertDialog({
        title: 'Sin paquetes encontrados',
        message: 'No hay paquetes marcados como ENCONTRADO para sincronizar.',
        variant: 'info'
      });
      return;
    }

    const confirmed = await confirmDialog({
      title: 'Sincronizar a Almacén Central',
      message: `¿Deseas actualizar el estado de los ${scannedItems.length} paquetes cotejados en el inventario principal a 'En Almacén Central Lince'?`,
      confirmText: 'Sincronizar paquetes',
      variant: 'info'
    });
    if (!confirmed) {
      return;
    }

    try {
      const updatedCount = await sheetsService.syncScannedToMainPackages(scannedItems);
      await alertDialog({
        title: 'Sincronización completada',
        message: `Se actualizaron ${updatedCount} paquetes en la base de datos central con éxito.`,
        variant: 'success'
      });
    } catch (err) {
      console.error('Error syncing to main packages:', err);
      await alertDialog({
        title: 'Error de sincronización',
        message: 'Error al sincronizar con el inventario principal.',
        variant: 'danger'
      });
    }
  };

  const handleClearScanAtRow = useCallback(async (itemId: string) => {
    setItems(prev =>
      prev.map(i =>
        i.id === itemId
          ? {
              ...i,
              tracking: '',
              notas: '',
              estado: 'PENDIENTE',
              escaneadoEn: undefined,
              escaneadoPor: undefined,
              vecesEscaneado: 0
            }
          : i
      )
    );

    try {
      await sheetsService.clearScanAtRow(itemId);
    } catch (err) {
      console.error('Error clearing scan at row:', err);
    }
  }, []);

  const handleTitleBlur = async (): Promise<boolean> => {
    if (!activeLibroId) return false;
    const trimmed = docTitle.trim();
    const currentBook = hojas.find(h => h.id === activeLibroId);
    if (!trimmed) {
      if (currentBook?.titulo) setDocTitle(currentBook.titulo);
      return false;
    }
    if (currentBook && currentBook.titulo === trimmed) {
      return false;
    }
    try {
      mutationVersionRef.current += 1;
      setHojas(prev => prev.map(h => (h.id === activeLibroId ? { ...h, titulo: trimmed } : h)));
      await sheetsService.updateSheetTitle(activeLibroId, trimmed);
      return true;
    } catch (err) {
      console.error('Error updating title:', err);
      if (currentBook?.titulo) {
        setDocTitle(currentBook.titulo);
        setHojas(prev => prev.map(h => (h.id === activeLibroId ? { ...h, titulo: currentBook.titulo } : h)));
      }
      return false;
    }
  };

  // Abrir y cerrar libros
  const openWorkbook = useCallback((libroId: string) => {
    initialUrlResolvedRef.current = true;
    setActiveLibroId(libroId);
    const root = hojas.find(h => h.id === libroId);
    if (root) setDocTitle(root.titulo || 'AMEX WR');

    const subSheets = hojas
      .filter(h => h.id === libroId || h.libroId === libroId)
      .sort((a, b) => new Date(a.creadoEn).getTime() - new Date(b.creadoEn).getTime());

    if (subSheets.length > 0) {
      setActiveHojaId(subSheets[0].id);
    } else {
      setActiveHojaId(libroId);
    }

    const code = getSheetLongCode(libroId);
    pushAppUrl(`/amex-excel/d/${code}`, {
      amexFromParent: true,
      amexSheetCode: code
    });
  }, [hojas]);

  const closeWorkbook = useCallback(() => {
    const mode = navigateBackOrFallback('/amex-excel');
    if (mode === 'replace') {
      setActiveLibroId(null);
      setActiveHojaId(null);
    }
  }, []);

  // Gestión de pestañas (hojas) dentro del libro activo
  const handleAddSubSheet = useCallback(async (customName?: string) => {
    if (!activeLibroId) return;
    const activeLibro = hojas.find(h => h.id === activeLibroId) as
      | (HojaCotejo & { templateMode?: SheetTemplateMode })
      | undefined;
    const currentCount = activeBookSheets.length;
    const tabName = customName?.trim() || `Hoja ${currentCount + 1}`;

    try {
      const newSubSheet = await sheetsService.createSubSheet(
        activeLibroId,
        tabName,
        operatorName,
        activeLibro?.tipoProceso || 'RECEPCION_LINCE',
        activeTemplateMode
      );
      if (newSubSheet) {
        setHojas(prev => [...prev, newSubSheet]);
        setActiveHojaId(newSubSheet.id);
        soundEffects.playBulkLoaded();
      }
    } catch (err) {
      console.error('Error creating sub-sheet:', err);
    }
  }, [activeLibroId, activeBookSheets.length, activeTemplateMode, hojas, operatorName]);

  const handleRenameTab = useCallback(async (sheetId: string, newTabName: string) => {
    if (!newTabName.trim()) return;
    try {
      await sheetsService.updateSheetTabName(sheetId, newTabName.trim());
      setHojas(prev =>
        prev.map(h =>
          h.id === sheetId
            ? { ...h, nombreHoja: newTabName.trim(), ...(h.libroId ? { titulo: newTabName.trim() } : {}) }
            : h
        )
      );
    } catch (err) {
      console.error('Error renaming tab:', err);
    }
  }, []);

  const handleDeleteTab = useCallback(async (sheetId: string) => {
    if (activeBookSheets.length <= 1) {
      await alertDialog({
        title: 'Límite de hojas',
        message: 'Un libro de cálculo debe tener al menos una hoja.',
        variant: 'warning'
      });
      return;
    }

    const sheetToDelete = hojas.find(h => h.id === sheetId);
    const sheetName = sheetToDelete?.nombreHoja || sheetToDelete?.titulo || 'esta hoja';
    const confirmed = await confirmDialog({
      title: 'Mover pestaña a la papelera',
      message: `¿Mover la pestaña "${sheetName}" a la papelera? Todos sus datos se conservarán y podrás restaurarla desde la Papelera de AMEX Excel.`,
      confirmText: 'Mover a la papelera',
      variant: 'warning'
    });
    if (!confirmed) {
      return;
    }

    const nowIso = new Date().toISOString();
    const prevHojas = hojas;
    const prevTrashed = trashedHojas;
    const prevActiveHojaId = activeHojaId;
    const remaining = activeBookSheets.filter(h => h.id !== sheetId);

    // Actualización optimista inmediata
    mutationVersionRef.current += 1;
    setHojas(prev => prev.filter(h => h.id !== sheetId));
    if (sheetToDelete) {
      setTrashedHojas(prev => [
        {
          ...sheetToDelete,
          eliminadoEn: nowIso,
          eliminadoPorNombre: operatorName || 'AMEX',
          motivoEliminacion: 'Movido a la papelera desde AMEX Excel'
        },
        ...prev.filter(h => h.id !== sheetId)
      ]);
    }
    if (activeHojaId === sheetId && remaining.length > 0) {
      setActiveHojaId(remaining[0].id);
    }

    try {
      await sheetsService.deleteSheet(sheetId, operatorName, undefined, {
        titulo: sheetToDelete?.titulo,
        libroId: sheetToDelete?.libroId ?? activeLibroId,
        nowIso
      });
    } catch (err) {
      console.error('Error deleting tab:', err);
      // Rollback si falla en BD
      setHojas(prevHojas);
      setTrashedHojas(prevTrashed);
      setActiveHojaId(prevActiveHojaId);
      await alertDialog({
        title: 'Error al mover pestaña a papelera',
        message: 'No se pudo mover la pestaña a la papelera. Intenta nuevamente.',
        variant: 'danger'
      });
    }
  }, [activeBookSheets, activeHojaId, activeLibroId, hojas, operatorName, trashedHojas]);

  const handleDuplicateTab = useCallback(async (sheetId: string) => {
    const target = hojas.find(h => h.id === sheetId);
    if (!target) return;
    try {
      const dup = await sheetsService.duplicateSheet(sheetId, operatorName, target);
      if (dup) {
        setHojas(prev => [...prev, dup]);
        setActiveHojaId(dup.id);
        soundEffects.playBulkLoaded();
      }
    } catch (err) {
      console.error('Error duplicating tab:', err);
    }
  }, [hojas, operatorName]);

  // Hub callbacks (para libros completos)
  const handleCreateSheetFromHub = async (
    title: string,
    tipoProceso?: TipoProcesoCotejo,
    templateMode?: SheetTemplateMode
  ) => {
    try {
      const resolvedMode = resolveSheetTemplateMode(tipoProceso, templateMode);
      const desc =
        resolvedMode === 'BLANK'
          ? 'Hoja de cálculo libre en blanco'
          : resolvedMode === 'WR_LOOKUP'
          ? 'Escáner de códigos WR con autocompletado desde Base de Datos'
          : 'Cotejo y pistoleo en tiempo real de bultos recibidos';
      const newBook = await sheetsService.createSheet(
        title,
        desc,
        tipoProceso,
        operatorName,
        null,
        'Hoja 1',
        resolvedMode
      );
      if (newBook) {
        mutationVersionRef.current += 1;
        initialUrlResolvedRef.current = true;
        setHojas(prev => [newBook, ...prev]);
        setActiveLibroId(newBook.id);
        setActiveHojaId(newBook.id);
        setDocTitle(newBook.titulo);
        const code = getSheetLongCode(newBook.id);
        pushAppUrl(`/amex-excel/d/${code}`, {
          amexFromParent: true,
          amexSheetCode: code
        });
      }
    } catch (err) {
      console.error('Error creating sheet from hub:', err);
    }
  };

  const handleRenameSheetFromHub = async (sheetId: string, newTitle: string) => {
    const prevHojas = hojas;
    mutationVersionRef.current += 1;
    setHojas(prev => prev.map(h => (h.id === sheetId ? { ...h, titulo: newTitle } : h)));
    if (activeLibroId === sheetId) setDocTitle(newTitle);
    try {
      await sheetsService.updateSheetTitle(sheetId, newTitle);
    } catch (err) {
      console.error('Error renaming sheet:', err);
      setHojas(prevHojas);
    }
  };

  const handleDeleteSheetFromHub = async (sheetId: string) => {
    const targetSheets = hojas.filter(h => h.id === sheetId || h.libroId === sheetId);
    const rootTarget = targetSheets.find(h => h.id === sheetId);
    const nowIso = new Date().toISOString();
    const prevHojas = hojas;
    const prevTrashed = trashedHojas;

    // Actualización optimista inmediata (0ms en UI)
    mutationVersionRef.current += 1;
    setHojas(prev => prev.filter(h => h.id !== sheetId && h.libroId !== sheetId));
    setTrashedHojas(prev => [
      ...targetSheets.map(s => ({
        ...s,
        eliminadoEn: nowIso,
        eliminadoPorNombre: operatorName || 'AMEX',
        motivoEliminacion: 'Movido a la papelera desde AMEX Excel'
      })),
      ...prev.filter(h => h.id !== sheetId && h.libroId !== sheetId)
    ]);
    if (activeLibroId === sheetId) {
      setActiveLibroId(null);
      setActiveHojaId(null);
      replaceAppUrl('/amex-excel', { amexNav: true, amexFromParent: false });
    }

    try {
      await sheetsService.deleteSheet(sheetId, operatorName, undefined, {
        titulo: rootTarget?.titulo,
        libroId: rootTarget?.libroId ?? null,
        nowIso
      });
    } catch (err) {
      console.error('Error moving sheet to trash:', err);
      // Rollback inmediato si falla en Supabase
      setHojas(prevHojas);
      setTrashedHojas(prevTrashed);
      await alertDialog({
        title: 'Error al mover a papelera',
        message: 'No se pudo mover la hoja a la papelera. Intenta nuevamente.',
        variant: 'danger'
      });
      throw err;
    }
  };

  const handleRestoreSheetFromHub = async (sheetId: string) => {
    const target = trashedHojas.find(h => h.id === sheetId);
    const nowIso = new Date().toISOString();
    const prevHojas = hojas;
    const prevTrashed = trashedHojas;

    // Determinar exactamente qué registros vuelven de la papelera
    const idsToRestore = new Set<string>([sheetId]);
    if (target) {
      if (target.libroId) {
        // Si es pestaña y su libro padre está en papelera, restaurar también el padre
        const trashedParent = trashedHojas.find(h => h.id === target.libroId);
        if (trashedParent) idsToRestore.add(trashedParent.id);
      } else if (target.eliminadoEn) {
        // Si es libro raíz, restaurar también las pestañas eliminadas junto con él
        trashedHojas.forEach(h => {
          if (h.libroId === sheetId && h.eliminadoEn === target.eliminadoEn) {
            idsToRestore.add(h.id);
          }
        });
      }
    }

    const restoredItems = trashedHojas
      .filter(h => idsToRestore.has(h.id))
      .map(h => ({
        ...h,
        eliminadoEn: null,
        eliminadoPor: null,
        eliminadoPorNombre: null,
        motivoEliminacion: null,
        actualizadoEn: nowIso
      }));

    // Actualización optimista inmediata (0ms en UI)
    mutationVersionRef.current += 1;
    setTrashedHojas(prev => prev.filter(h => !idsToRestore.has(h.id)));
    if (restoredItems.length > 0) {
      setHojas(prev => {
        const existingIds = new Set(restoredItems.map(r => r.id));
        return [...restoredItems, ...prev.filter(h => !existingIds.has(h.id))];
      });
    }

    try {
      await sheetsService.restoreSheet(sheetId, target ? {
        titulo: target.titulo,
        libroId: target.libroId ?? null,
        eliminadoEn: target.eliminadoEn ?? null,
        nowIso
      } : undefined);
      if (restoredItems.length === 0) {
        await fetchHojas();
      }
    } catch (err) {
      console.error('Error restoring sheet:', err);
      // Rollback inmediato si falla en Supabase
      setHojas(prevHojas);
      setTrashedHojas(prevTrashed);
      await alertDialog({
        title: 'Error al restaurar',
        message: 'No se pudo restaurar la hoja desde la papelera.',
        variant: 'danger'
      });
      throw err;
    }
  };

  const handlePermanentDeleteSheetFromHub = async (sheetId: string) => {
    const target = trashedHojas.find(h => h.id === sheetId);
    const prevTrashed = trashedHojas;

    // Actualización optimista inmediata (0ms en UI)
    mutationVersionRef.current += 1;
    setTrashedHojas(prev => prev.filter(h => h.id !== sheetId && h.libroId !== sheetId));

    try {
      await sheetsService.permanentlyDeleteSheet(sheetId, target ? {
        titulo: target.titulo,
        eliminadoEn: target.eliminadoEn ?? null
      } : undefined);
    } catch (err) {
      console.error('Error permanently deleting sheet:', err);
      // Rollback inmediato si falla en Supabase
      setTrashedHojas(prevTrashed);
      await alertDialog({
        title: 'Error al eliminar definitivamente',
        message: 'No se pudo eliminar definitivamente la hoja.',
        variant: 'danger'
      });
      throw err;
    }
  };

  const handleDuplicateSheetFromHub = async (sheetId: string) => {
    const original = hojas.find(h => h.id === sheetId);
    if (!original) return;

    try {
      const newBook = await sheetsService.duplicateSheet(sheetId, operatorName, original);
      if (newBook) {
        mutationVersionRef.current += 1;
        initialUrlResolvedRef.current = true;
        setHojas(prev => [newBook, ...prev]);
        setActiveLibroId(newBook.id);
        setActiveHojaId(newBook.id);
        setDocTitle(newBook.titulo);
        const code = getSheetLongCode(newBook.id);
        pushAppUrl(`/amex-excel/d/${code}`, {
          amexFromParent: true,
          amexSheetCode: code
        });
      }
    } catch (err) {
      console.error('Error duplicating sheet:', err);
    }
  };

  return {
    hojas,
    setHojas,
    trashedHojas,
    isLoadingTrash,
    libros,
    activeBookSheets,
    activeLibroId,
    setActiveLibroId,
    activeHojaId,
    setActiveHojaId,
    activeTemplateMode,
    openWorkbook,
    closeWorkbook,
    handleAddSubSheet,
    handleRenameTab,
    handleDeleteTab,
    handleDuplicateTab,
    items,
    setItems,
    isLoadingSheets,
    isLoadingItems,
    docTitle,
    setDocTitle,
    isStarred,
    setIsStarred,
    searchInSheet,
    setSearchInSheet,
    inheritedConsignees,
    allScannedCodes,
    checkCodeInManifest,
    sheetRows,
    visibleRows,
    stats,
    fetchHojas,
    fetchItems,
    handleLoadFromDatabase,
    handleExportExcel,
    handleResetScans,
    handleSyncToMainPackages,
    handleClearScanAtRow,
    handleTitleBlur,
    handleCreateSheetFromHub,
    handleRenameSheetFromHub,
    handleDeleteSheetFromHub,
    handleRestoreSheetFromHub,
    handlePermanentDeleteSheetFromHub,
    handleDuplicateSheetFromHub
  };
}
