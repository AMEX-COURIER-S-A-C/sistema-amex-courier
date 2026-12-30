import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ActaEntregaData,
  ActaHistorialItem,
  ActaPaqueteItem,
  ActaTibCrossSummary,
  DEFAULT_ACTA_DATA,
  CloudSyncStatus,
  MAX_ACTA_PAQUETES,
} from '../types';
import {
  createEmptyActaItem,
  createManualActaItem,
  getResolvedActaItems,
  mergeTibMatchResults,
  normalizeActaWrCode,
  parseRawWrInput,
  sanitizeActaRecibidoDni,
  sortActaItemsByConsignatario,
  syncPaquetesDetalle,
  type TibCrossApiRow,
} from '../utils/actaPackages';
import { consumeFormatoEntregaHandoff } from '../utils/actaHandoff';
import { generateActaEntregaPdf, printActaEntregaPdf } from '../services/acta-pdf.service';
import { generateActaEntregaDocx } from '../services/acta-docx.service';
import { buildActaPrintMeta } from '../utils/actaPrintMeta';
import { ActaCloudService } from '../services/actaCloud.service';
import { Cliente, Paquete } from '@/types';
import { z } from 'zod';
import {
  readVersionedStorage,
  writeVersionedStorage,
  removeVersionedStorage,
} from '@/lib/storage/versionedStorage';

const STORAGE_KEY = 'amex_actas_entrega_historial';
const STORAGE_KEY_DRAFT = 'amex_actas_entrega_draft';

const LogoStyleSchema = z.enum(['original', 'clean', 'badge']);

const ActaPaqueteItemSchema: z.ZodType<ActaPaqueteItem> = z.object({
  wr: z.string(),
  consignatario: z.string(),
  tracking: z.string(),
  tipo: z.string(),
  pesoKg: z.number().nullable(),
  matchStatus: z.enum(['pending', 'matched', 'not_found', 'manual']),
});

const ActaEntregaSchema: z.ZodType<ActaEntregaData> = z.object({
  id: z.string().optional(),
  fecha: z.string(),
  remitente: z.string(),
  destinatario: z.string(),
  paquetes: z.array(z.string()),
  paquetesDetalle: z.array(ActaPaqueteItemSchema).optional(),
  cargoTexto: z.string(),
  recibidoPorNombre: z.string(),
  recibidoPorDni: z.string().optional(),
  recibidoPorFecha: z.string(),
  recibidoPorHora: z.string(),
  logoStyle: LogoStyleSchema.optional(),
  notas: z.string().optional(),
});

const ActaHistorialItemSchema: z.ZodType<ActaHistorialItem> = z.object({
  id: z.string(),
  fecha: z.string(),
  remitente: z.string(),
  destinatario: z.string(),
  paquetes: z.array(z.string()),
  paquetesDetalle: z.array(ActaPaqueteItemSchema).optional(),
  cargoTexto: z.string(),
  recibidoPorNombre: z.string(),
  recibidoPorDni: z.string().optional(),
  recibidoPorFecha: z.string(),
  recibidoPorHora: z.string(),
  logoStyle: LogoStyleSchema.optional(),
  notas: z.string().optional(),
  creadoEn: z.string(),
  operadorNombre: z.string().optional(),
  operadorEmail: z.string().optional(),
});

const ACTA_HISTORIAL_STORAGE_CONFIG = {
  key: STORAGE_KEY,
  version: 1,
  schema: z.array(ActaHistorialItemSchema),
};

const ACTA_DRAFT_STORAGE_CONFIG = {
  key: STORAGE_KEY_DRAFT,
  version: 1,
  schema: ActaEntregaSchema,
};

const DAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const LEGACY_SHORT_DATE_REGEX = /^(Ene|Feb|Mar|Abr|May|Jun|Jul|Ago|Sep|Set|Oct|Nov|Dic)\s+\d{1,2},?\s+\d{4}$/i;
const FULL_DATE_WITHOUT_SLASH_REGEX = /^(Domingo|Lunes|Martes|Miércoles|Jueves|Viernes|Sábado),\s+\d{1,2}\s+de\s+[a-záéíóú]+\s+del\s+\d{4}$/i;

export function getTodayIsoLima(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const pick = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value || '01';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

export function formatActaFechaFromIso(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return getTodayFormatted();
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const safeDate = new Date(Date.UTC(year, monthIdx, day, 12, 0, 0));
  const weekday = DAYS_ES[safeDate.getUTCDay()] || 'Lunes';
  const monthName = MONTHS_ES[monthIdx] || 'enero';
  const dd = String(day).padStart(2, '0');
  const mm = String(monthIdx + 1).padStart(2, '0');
  return `${weekday}, ${day} de ${monthName} del ${year} - ${dd}/${mm}/${year}`;
}

export function parseActaFechaToIso(fecha?: string): string {
  const text = (fecha || '').trim();
  const slashMatch = /(\d{2})\/(\d{2})\/(\d{4})/.exec(text);
  if (slashMatch) {
    return `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`;
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (isoMatch) return text;
  return getTodayIsoLima();
}

export function getTodayFormatted(date: Date = new Date()): string {
  return formatActaFechaFromIso(getTodayIsoLima(date));
}

function normalizeDraftFecha(fecha?: string): string {
  const trimmed = (fecha || '').trim();
  if (!trimmed || LEGACY_SHORT_DATE_REGEX.test(trimmed)) {
    return getTodayFormatted();
  }
  if (FULL_DATE_WITHOUT_SLASH_REGEX.test(trimmed)) {
    return getTodayFormatted();
  }
  return trimmed;
}

function hydrateActaData(raw: ActaEntregaData): ActaEntregaData {
  const detalle = syncPaquetesDetalle(raw.paquetes || [], raw.paquetesDetalle);
  return {
    ...raw,
    cargoTexto: raw.cargoTexto ?? DEFAULT_ACTA_DATA.cargoTexto,
    recibidoPorDni: sanitizeActaRecibidoDni(raw.recibidoPorDni),
    paquetes: detalle.map((d) => d.wr),
    paquetesDetalle: detalle,
  };
}

export function useFormatoEntrega(
  paquetesAlmacen: Paquete[] = [],
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null
) {
  const [formData, setFormData] = useState<ActaEntregaData>(() => ({
    ...DEFAULT_ACTA_DATA,
    fecha: getTodayFormatted(),
  }));

  const [rawPasteText, setRawPasteText] = useState('');
  const [singlePackageInput, setSinglePackageInput] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isCrossingTib, setIsCrossingTib] = useState(false);
  const [lastCrossSummary, setLastCrossSummary] = useState<ActaTibCrossSummary | null>(null);
  const [historial, setHistorial] = useState<ActaHistorialItem[]>([]);
  const [isHistorialOpen, setIsHistorialOpen] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('synced');

  const isHydratedRef = useRef<boolean>(false);
  const handoffAppliedRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const formDataRef = useRef<ActaEntregaData>(formData);
  formDataRef.current = formData;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Ejecutor reutilizable del cruce con TIB (RAM del VPS)
  const executeTibCrossForItems = useCallback(
    async (workingItems: ActaPaqueteItem[], sourceNotice?: string) => {
      if (workingItems.length === 0) return;

      const uniqueWrs = Array.from(new Set(workingItems.map((i) => i.wr).filter(Boolean)));
      setIsCrossingTib(true);

      try {
        const res = await fetch('/api/cobros/cruzar-planilla', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            wrs: uniqueWrs,
            fuente: 'sent',
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Error al cruzar con TIB (HTTP ${res.status}).`);
        }

        const filasApi: TibCrossApiRow[] = Array.isArray(json.filas) ? json.filas : [];
        const { items: mergedItems, matchedCount, notFoundWrs } = mergeTibMatchResults(
          workingItems,
          filasApi
        );

        // Nunca tocar formData.destinatario automáticamente (decisión del usuario)
        setFormData((prev) => ({
          ...prev,
          paquetes: mergedItems.map((d) => d.wr),
          paquetesDetalle: mergedItems,
        }));

        setLastCrossSummary({
          total: mergedItems.length,
          matched: matchedCount,
          notFoundWrs,
          vpsProcesado: Boolean(json.vps_procesado),
          duracionMs: typeof json.duracion_ms === 'number' ? json.duracion_ms : undefined,
        });

        const prefix = sourceNotice ? `${sourceNotice} · ` : '';
        const msInfo = typeof json.duracion_ms === 'number' ? ` en ${json.duracion_ms} ms` : '';
        if (notFoundWrs.length > 0) {
          showToast(
            `${prefix}Cruce TIB completado${msInfo}: ${matchedCount}/${mergedItems.length} encontrados (${notFoundWrs.length} sin match).`
          );
        } else {
          showToast(
            `${prefix}¡Cruce TIB 100% completado${msInfo}! ${matchedCount}/${mergedItems.length} paquetes cargados.`
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error inesperado al cruzar con TIB.';
        showToast(msg);
      } finally {
        setIsCrossingTib(false);
      }
    },
    [showToast]
  );

  // Carga inicial (Prioridad: Handoff desde Amex Excel -> Supabase Nube -> localStorage)
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const cloudHist = await ActaCloudService.fetchHistorialFromCloud(30);
        if (isMounted && cloudHist.length > 0) {
          setHistorial(cloudHist);
          writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, cloudHist);
        } else {
          const stored = readVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, []);
          if (isMounted && stored.length > 0) {
            setHistorial(
              stored.map((item) => ({
                ...item,
                ...hydrateActaData(item),
              }))
            );
          }
        }
      } catch {
        const stored = readVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, []);
        if (isMounted && stored.length > 0) {
          setHistorial(
            stored.map((item) => ({
              ...item,
              ...hydrateActaData(item),
            }))
          );
        }
      }

      // Si ya se aplicó un handoff desde Amex Excel en esta sesión, no pisar con borrador antiguo
      if (handoffAppliedRef.current) {
        return;
      }

      // Revisar handoff entrante desde Amex Excel (nueva pestaña)
      const handoff = consumeFormatoEntregaHandoff();
      if (handoff && handoff.wrs.length > 0) {
        handoffAppliedRef.current = true;
        const normalizedWrs = handoff.wrs
          .map((w) => normalizeActaWrCode(w))
          .filter(Boolean)
          .slice(0, MAX_ACTA_PAQUETES);
        const handoffItems = normalizedWrs.map((wr) => createEmptyActaItem(wr));

        if (typeof window !== 'undefined' && window.location.search.includes('from=amex-excel')) {
          window.history.replaceState(null, '', '/formato-entrega');
        }

        if (isMounted) {
          setFormData({
            ...DEFAULT_ACTA_DATA,
            fecha: getTodayFormatted(),
            paquetes: handoffItems.map((i) => i.wr),
            paquetesDetalle: handoffItems,
          });
          setCloudSyncStatus('synced');
          isHydratedRef.current = true;

          const sourceLabel = handoff.sourceTitle
            ? `Importados ${handoffItems.length} WRs de "${handoff.sourceTitle}"`
            : `Importados ${handoffItems.length} WRs desde Amex Excel`;

          if (handoff.autoCrossTib) {
            showToast(`${sourceLabel}. Cruzando con TIB (VPS RAM)...`);
            void executeTibCrossForItems(handoffItems, sourceLabel);
          } else {
            showToast(sourceLabel);
          }
        }
        return;
      }

      if (currentUser?.email) {
        setCloudSyncStatus('saving');
        const cloudDraft = await ActaCloudService.loadDraftFromCloud(currentUser.email);
        if (isMounted && cloudDraft && !handoffAppliedRef.current) {
          const hydrated = hydrateActaData(cloudDraft);
          setFormData({ ...hydrated, fecha: normalizeDraftFecha(hydrated.fecha) });
          setCloudSyncStatus('synced');
          isHydratedRef.current = true;
          return;
        }
      }

      const localDraft = readVersionedStorage<ActaEntregaData | null>(
        { ...ACTA_DRAFT_STORAGE_CONFIG, schema: ActaEntregaSchema.nullable() },
        null
      );
      if (isMounted && localDraft && !handoffAppliedRef.current) {
        const hydrated = hydrateActaData(localDraft);
        setFormData({ ...hydrated, fecha: normalizeDraftFecha(hydrated.fecha) });
      }

      if (isMounted) {
        setCloudSyncStatus('synced');
        isHydratedRef.current = true;
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.email, executeTibCrossForItems, showToast]);

  // Guardado automático debounced en la nube
  useEffect(() => {
    if (!isHydratedRef.current) return;

    writeVersionedStorage(ACTA_DRAFT_STORAGE_CONFIG, formData);

    if (!currentUser?.email) return;

    setCloudSyncStatus('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(async () => {
      const ok = await ActaCloudService.saveDraftToCloud({
        formData,
        userEmail: currentUser.email!,
        userId: currentUser?.id,
      });
      setCloudSyncStatus(ok ? 'synced' : 'error');
    }, 1500);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [formData, currentUser?.email, currentUser?.id]);

  // Guardar en historial (Nube + Local)
  const saveActaToHistorial = useCallback(
    (data: ActaEntregaData) => {
      if (!data.destinatario && (!data.paquetes || data.paquetes.length === 0)) return;

      const hydrated = hydrateActaData(data);
      const newItem: ActaHistorialItem = {
        ...hydrated,
        id: `acta-${Date.now()}`,
        creadoEn: new Date().toISOString(),
        operadorNombre: currentUser?.nombre || 'Operador Logístico',
        operadorEmail: currentUser?.email || '',
      };

      setHistorial((prev) => {
        const updated = [newItem, ...prev.filter((x) => x.id !== newItem.id)].slice(0, 30);
        writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, updated);
        return updated;
      });

      ActaCloudService.saveActaToCloud({
        data: hydrated,
        operadorNombre: currentUser?.nombre,
        operadorEmail: currentUser?.email,
        operadorId: currentUser?.id,
      }).catch((err) => console.warn('Error guardando acta en nube:', err));
    },
    [currentUser?.nombre, currentUser?.email, currentUser?.id]
  );

  // Actualizar un campo del formulario
  const updateField = useCallback(
    <K extends keyof ActaEntregaData>(field: K, value: ActaEntregaData[K]) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  // Seleccionar un cliente existente y autocompletar únicamente destinatario
  // (no copiar automáticamente a "Recibido por" / Nombre ni DNI/CE)
  const handleSelectCliente = useCallback(
    (cliente: Cliente) => {
      const fullName = `${cliente.nombre} ${cliente.apellido || ''}`.trim();
      setFormData((prev) => ({
        ...prev,
        destinatario: fullName,
        recibidoPorDni: sanitizeActaRecibidoDni(prev.recibidoPorDni),
      }));

      const clientPkgs = paquetesAlmacen.filter((p) => {
        const clientDocMatch = Boolean(
          cliente.documentoIdentidad && (p as any).cliente?.documentoIdentidad === cliente.documentoIdentidad
        );
        const clientIdMatch = Boolean(p.clienteId && p.clienteId === cliente.id);
        const nameMatch = Boolean(
          p.nombreConsignatario &&
            p.nombreConsignatario.toLowerCase().includes(cliente.nombre.toLowerCase())
        );
        return clientDocMatch || clientIdMatch || nameMatch;
      });

      if (clientPkgs.length > 0) {
        showToast(`Cliente seleccionado. ${clientPkgs.length} paquete(s) detectado(s) en inventario.`);
      } else {
        showToast(`Cliente seleccionado: ${fullName}`);
      }
    },
    [paquetesAlmacen, showToast]
  );

  // Cargar automáticamente los paquetes del almacén asignados al cliente actual (ya enriquecidos)
  const handleLoadWarehousePackagesForClient = useCallback(() => {
    if (!formData.destinatario) {
      showToast('Por favor escribe o selecciona un destinatario primero.');
      return;
    }

    const term = formData.destinatario.toLowerCase().trim();
    const matches = paquetesAlmacen.filter((p) => {
      const name = (p.nombreConsignatario || '').toLowerCase();
      const wr = (p.numeroReciboBodega || '').toLowerCase();
      return name.includes(term) || term.includes(name) || wr.includes(term);
    });

    if (matches.length === 0) {
      showToast(`No se encontraron paquetes en inventario para "${formData.destinatario}".`);
      return;
    }

    setFormData((prev) => {
      const existingDetalle = getResolvedActaItems(prev);
      const existingWrs = new Set(existingDetalle.map((d) => d.wr));
      const additions: ActaPaqueteItem[] = [];

      for (const m of matches) {
        const wr = normalizeActaWrCode(m.numeroReciboBodega || '');
        if (!wr || existingWrs.has(wr)) continue;
        existingWrs.add(wr);
        additions.push({
          wr,
          consignatario: (m.nombreConsignatario || '').trim().toUpperCase(),
          tracking: (m.tracking || '').trim(),
          tipo: (m.tipoEmpaque || 'CAJA').trim().toUpperCase(),
          pesoKg: typeof m.pesoKg === 'number' && Number.isFinite(m.pesoKg) ? m.pesoKg : null,
          matchStatus: 'matched',
        });
      }

      const combined = [...existingDetalle, ...additions].slice(0, MAX_ACTA_PAQUETES);
      if (existingDetalle.length + additions.length > MAX_ACTA_PAQUETES) {
        showToast(`Se añadieron paquetes hasta el límite de ${MAX_ACTA_PAQUETES}.`);
      } else {
        showToast(`Se añadieron ${additions.length} paquetes desde el inventario.`);
      }

      return {
        ...prev,
        paquetes: combined.map((c) => c.wr),
        paquetesDetalle: combined,
      };
    });
  }, [formData.destinatario, paquetesAlmacen, showToast]);

  // Agregar una fila vacía directamente en la tabla editable (estilo Facturas)
  const handleAddEmptyPackage = useCallback(() => {
    let added = false;
    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      if (currentDetalle.length >= MAX_ACTA_PAQUETES) {
        showToast(`Límite alcanzado: máximo ${MAX_ACTA_PAQUETES} paquetes permitidos por acta.`);
        return prev;
      }
      added = true;
      const nextDetalle = [...currentDetalle, createManualActaItem()];
      return {
        ...prev,
        paquetes: nextDetalle.map((d) => d.wr),
        paquetesDetalle: nextDetalle,
      };
    });
    return added;
  }, [showToast]);

  // Agregar un paquete individualmente (hasta MAX_ACTA_PAQUETES)
  const handleAddSinglePackage = useCallback(() => {
    const code = normalizeActaWrCode(singlePackageInput);
    if (!code) return;

    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      if (currentDetalle.length >= MAX_ACTA_PAQUETES) {
        showToast(`Límite alcanzado: máximo ${MAX_ACTA_PAQUETES} paquetes permitidos por acta.`);
        return prev;
      }
      const nextDetalle = [...currentDetalle, createEmptyActaItem(code)];
      return {
        ...prev,
        paquetes: nextDetalle.map((d) => d.wr),
        paquetesDetalle: nextDetalle,
      };
    });

    setSinglePackageInput('');
  }, [singlePackageInput, showToast]);

  // Pegado masivo de códigos WR / Trackings (hasta MAX_ACTA_PAQUETES, permite duplicados multibulto)
  const handleProcessPasteText = useCallback(() => {
    if (!rawPasteText.trim()) return;

    const extracted = parseRawWrInput(rawPasteText);
    if (extracted.length === 0) {
      showToast('No se detectaron códigos válidos en el texto.');
      return;
    }

    const counts = new Map<string, number>();
    extracted.forEach((c) => counts.set(c, (counts.get(c) || 0) + 1));
    const repeated = Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([code, count]) => `${code} (${count}x)`);

    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      const newItems = extracted.map((code) => createEmptyActaItem(code));
      const combined = [...currentDetalle, ...newItems];

      if (combined.length > MAX_ACTA_PAQUETES) {
        const sliced = combined.slice(0, MAX_ACTA_PAQUETES);
        showToast(
          `Se agregaron hasta ${MAX_ACTA_PAQUETES} paquetes (${combined.length - MAX_ACTA_PAQUETES} excedentes omitidos).`
        );
        return {
          ...prev,
          paquetes: sliced.map((d) => d.wr),
          paquetesDetalle: sliced,
        };
      }

      if (repeated.length > 0) {
        showToast(
          `Se agregaron ${extracted.length} paquetes (atención: ${repeated.slice(0, 4).join(', ')} vienen repetidos).`
        );
      } else {
        showToast(`Se agregaron ${extracted.length} códigos (${combined.length} en total). Pulsa "Cruzar con TIB" para extraer los datos.`);
      }

      return {
        ...prev,
        paquetes: combined.map((d) => d.wr),
        paquetesDetalle: combined,
      };
    });

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setRawPasteText('');
  }, [rawPasteText, showToast]);

  // Cruce con TIB en la RAM del VPS (reutilizando exactamente /api/cobros/cruzar-planilla de Cobros 4.2)
  const handleCrossWithTib = useCallback(async () => {
    if (isCrossingTib) return;

    // 1. Si el usuario dejó texto en el cuadro de pegado sin pulsar "Agregar", incorporarlo primero
    const pendingExtracted = rawPasteText.trim() ? parseRawWrInput(rawPasteText) : [];
    const currentDetalle = getResolvedActaItems(formDataRef.current);

    let workingItems: ActaPaqueteItem[] = currentDetalle;
    if (pendingExtracted.length > 0) {
      const combined = [
        ...currentDetalle,
        ...pendingExtracted.map((code) => createEmptyActaItem(code)),
      ].slice(0, MAX_ACTA_PAQUETES);
      workingItems = combined;
      setFormData((prev) => ({
        ...prev,
        paquetes: combined.map((d) => d.wr),
        paquetesDetalle: combined,
      }));
      if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setRawPasteText('');
    }

    if (workingItems.length === 0) {
      showToast('Pega o agrega al menos un código WR antes de cruzar con TIB.');
      return;
    }

    await executeTibCrossForItems(workingItems);
  }, [executeTibCrossForItems, isCrossingTib, rawPasteText, showToast]);

  // Edición directa en tabla (Código WR, Consignatario, Tracking, Tipo, Peso)
  const handleUpdatePackageDetail = useCallback(
    (
      index: number,
      patch: Partial<Pick<ActaPaqueteItem, 'wr' | 'consignatario' | 'tracking' | 'tipo' | 'pesoKg'>>,
      options?: { normalizeWr?: boolean }
    ) => {
      setFormData((prev) => {
        const currentDetalle = getResolvedActaItems(prev);
        if (index < 0 || index >= currentDetalle.length) return prev;
        const target = currentDetalle[index];
        let nextWr = target.wr;
        if (patch.wr !== undefined) {
          const upperWr = patch.wr.toUpperCase();
          nextWr = options?.normalizeWr
            ? normalizeActaWrCode(upperWr) || upperWr.trim()
            : upperWr;
        }
        const updatedItem: ActaPaqueteItem = {
          ...target,
          wr: nextWr,
          consignatario:
            patch.consignatario !== undefined ? patch.consignatario.toUpperCase() : target.consignatario,
          tracking: patch.tracking !== undefined ? patch.tracking : target.tracking,
          tipo: patch.tipo !== undefined ? patch.tipo.toUpperCase() : target.tipo,
          pesoKg: patch.pesoKg !== undefined ? patch.pesoKg : target.pesoKg,
          matchStatus: 'manual',
        };
        const nextDetalle = currentDetalle.map((item, idx) => (idx === index ? updatedItem : item));
        return {
          ...prev,
          paquetes: nextDetalle.map((d) => d.wr),
          paquetesDetalle: nextDetalle,
        };
      });
    },
    []
  );

  // Ordenar filas por Consignatario (A-Z) opcionalmente
  const handleSortByConsignatario = useCallback(() => {
    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      if (currentDetalle.length < 2) return prev;
      const sorted = sortActaItemsByConsignatario(currentDetalle);
      return {
        ...prev,
        paquetes: sorted.map((d) => d.wr),
        paquetesDetalle: sorted,
      };
    });
    showToast('Filas ordenadas alfabéticamente por Consignatario.');
  }, [showToast]);

  // Eliminar duplicados si el usuario desea unificar códigos repetidos
  const handleDeduplicatePackages = useCallback(() => {
    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      const seen = new Set<string>();
      const unique: ActaPaqueteItem[] = [];
      for (const item of currentDetalle) {
        if (!item.wr.trim()) {
          unique.push(item);
          continue;
        }
        if (!seen.has(item.wr)) {
          seen.add(item.wr);
          unique.push(item);
        }
      }
      const removed = currentDetalle.length - unique.length;
      if (removed > 0) {
        showToast(`Se unificaron ${removed} códigos duplicados.`);
      } else {
        showToast('No hay códigos duplicados en la lista.');
      }
      return {
        ...prev,
        paquetes: unique.map((d) => d.wr),
        paquetesDetalle: unique,
      };
    });
  }, [showToast]);

  // Eliminar un paquete de la lista
  const handleRemovePackage = useCallback((index: number) => {
    setFormData((prev) => {
      const currentDetalle = getResolvedActaItems(prev);
      const nextDetalle = currentDetalle.filter((_, i) => i !== index);
      return {
        ...prev,
        paquetes: nextDetalle.map((d) => d.wr),
        paquetesDetalle: nextDetalle,
      };
    });
  }, []);

  // Limpiar lista de paquetes
  const handleClearPackages = useCallback(() => {
    setFormData((prev) => ({ ...prev, paquetes: [], paquetesDetalle: [] }));
    setLastCrossSummary(null);
    showToast('Lista de paquetes vaciada.');
  }, [showToast]);

  // Limpiar formulario completo a valores por defecto
  const handleResetForm = useCallback(() => {
    setFormData({
      ...DEFAULT_ACTA_DATA,
      fecha: getTodayFormatted(),
      destinatario: '',
      paquetes: [],
      paquetesDetalle: [],
      recibidoPorNombre: '',
      recibidoPorDni: '',
    });
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setRawPasteText('');
    setSinglePackageInput('');
    setLastCrossSummary(null);
    removeVersionedStorage(STORAGE_KEY_DRAFT);
    if (currentUser?.email) {
      ActaCloudService.clearDraftFromCloud(currentUser.email).catch(() => {});
    }
    showToast('Formulario restablecido.');
  }, [currentUser?.email, showToast]);

  // Cargar acta guardada desde historial
  const handleRestoreFromHistorial = useCallback(
    (item: ActaHistorialItem) => {
      const hydrated = hydrateActaData({
        fecha: item.fecha || getTodayFormatted(),
        remitente: item.remitente || 'AMEX COURIER',
        destinatario: item.destinatario || '',
        paquetes: [...(item.paquetes || [])],
        paquetesDetalle: item.paquetesDetalle ? [...item.paquetesDetalle] : undefined,
        cargoTexto: item.cargoTexto || DEFAULT_ACTA_DATA.cargoTexto,
        recibidoPorNombre: item.recibidoPorNombre || '',
        recibidoPorDni: item.recibidoPorDni || '',
        recibidoPorFecha: item.recibidoPorFecha || '',
        recibidoPorHora: item.recibidoPorHora || '',
        logoStyle: item.logoStyle || 'clean',
      });
      setFormData(hydrated);
      setLastCrossSummary(null);
      setIsHistorialOpen(false);
      showToast(`Acta de "${item.destinatario || 'Cliente'}" cargada.`);
    },
    [showToast]
  );

  // Borrar elemento del historial
  const handleDeleteHistorialItem = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setHistorial((prev) => {
        const updated = prev.filter((x) => x.id !== id);
        writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, updated);
        return updated;
      });
      if (id && /^[0-9a-f-]{36}$/i.test(id)) {
        ActaCloudService.deleteActaFromCloud(id, currentUser?.nombre || undefined).catch(() => {});
      }
      showToast('Acta eliminada del historial.');
    },
    [showToast]
  );

  // Acción: Impresión A4 directa mediante el PDF vectorial (0 encabezados del navegador)
  const handlePrint = useCallback(async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      await printActaEntregaPdf(formData, buildActaPrintMeta(currentUser));
      saveActaToHistorial(formData);
    } catch (err) {
      console.error(err);
      showToast('Error al preparar la impresión A4.');
    } finally {
      setIsExporting(false);
    }
  }, [formData, currentUser, isExporting, saveActaToHistorial, showToast]);

  // Acción: Exportar PDF (solo guarda historial tras exportación exitosa)
  const handleExportPdf = useCallback(async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      await generateActaEntregaPdf(formData, undefined, buildActaPrintMeta(currentUser));
      saveActaToHistorial(formData);
      showToast('¡PDF del Acta de Entrega generado y descargado!');
    } catch (err) {
      console.error(err);
      showToast('Error al generar el archivo PDF.');
    } finally {
      setIsExporting(false);
    }
  }, [formData, currentUser, isExporting, saveActaToHistorial, showToast]);

  // Acción: Exportar Word (.docx) (solo guarda historial tras exportación exitosa)
  const handleExportDocx = useCallback(async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      await generateActaEntregaDocx(formData, undefined, buildActaPrintMeta(currentUser));
      saveActaToHistorial(formData);
      showToast('¡Documento Word (.docx) generado y descargado!');
    } catch (err) {
      console.error(err);
      showToast('Error al exportar documento Word.');
    } finally {
      setIsExporting(false);
    }
  }, [formData, currentUser, isExporting, saveActaToHistorial, showToast]);

  return {
    formData,
    rawPasteText,
    setRawPasteText,
    singlePackageInput,
    setSinglePackageInput,
    toastMessage,
    isExporting,
    isCrossingTib,
    lastCrossSummary,
    historial,
    isHistorialOpen,
    setIsHistorialOpen,
    updateField,
    handleSelectCliente,
    handleLoadWarehousePackagesForClient,
    handleAddEmptyPackage,
    handleAddSinglePackage,
    handleProcessPasteText,
    handleCrossWithTib,
    handleUpdatePackageDetail,
    handleSortByConsignatario,
    handleRemovePackage,
    handleClearPackages,
    handleDeduplicatePackages,
    handleResetForm,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handlePrint,
    handleExportPdf,
    handleExportDocx,
    cloudSyncStatus,
  };
}
