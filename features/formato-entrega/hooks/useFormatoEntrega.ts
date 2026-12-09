import { useState, useEffect, useCallback, useRef } from 'react';
import { ActaEntregaData, ActaHistorialItem, DEFAULT_ACTA_DATA, CloudSyncStatus } from '../types';
import { generateActaEntregaPdf } from '../services/acta-pdf.service';
import { generateActaEntregaDocx } from '../services/acta-docx.service';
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

const ActaEntregaSchema: z.ZodType<ActaEntregaData> = z.object({
  id: z.string().optional(),
  fecha: z.string(),
  remitente: z.string(),
  destinatario: z.string(),
  paquetes: z.array(z.string()),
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

export function getTodayFormatted(): string {
  const date = new Date();
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const month = months[date.getMonth()];
  const day = date.getDate();
  const year = date.getFullYear();
  return `${month} ${day}, ${year}`;
}

export function useFormatoEntrega(
  paquetesAlmacen: Paquete[] = [],
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null
) {
  const [formData, setFormData] = useState<ActaEntregaData>(() => ({
    ...DEFAULT_ACTA_DATA,
    fecha: getTodayFormatted()
  }));

  const [rawPasteText, setRawPasteText] = useState('');
  const [singlePackageInput, setSinglePackageInput] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [historial, setHistorial] = useState<ActaHistorialItem[]>([]);
  const [isHistorialOpen, setIsHistorialOpen] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('synced');

  const isHydratedRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Mostrar mensaje toast temporal
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(prev => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  // Carga inicial (Prioridad: Supabase Nube -> Fallback: localStorage)
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      // 1. Cargar historial desde la nube primero
      try {
        const cloudHist = await ActaCloudService.fetchHistorialFromCloud(30);
        if (isMounted && cloudHist.length > 0) {
          setHistorial(cloudHist);
          writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, cloudHist);
        } else {
          const stored = readVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, []);
          if (isMounted && stored.length > 0) setHistorial(stored);
        }
      } catch {
        const stored = readVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, []);
        if (isMounted && stored.length > 0) setHistorial(stored);
      }

      // 2. Cargar borrador activo del usuario si está autenticado
      if (currentUser?.email) {
        setCloudSyncStatus('saving');
        const cloudDraft = await ActaCloudService.loadDraftFromCloud(currentUser.email);
        if (isMounted && cloudDraft) {
          setFormData(cloudDraft);
          setCloudSyncStatus('synced');
          isHydratedRef.current = true;
          return;
        }
      }

      // Fallback a borrador local
      const localDraft = readVersionedStorage<ActaEntregaData | null>(
        { ...ACTA_DRAFT_STORAGE_CONFIG, schema: ActaEntregaSchema.nullable() },
        null
      );
      if (isMounted && localDraft) {
        setFormData(localDraft);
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
  }, [currentUser?.email]);

  // Guardado automático debounced en la nube
  useEffect(() => {
    if (!isHydratedRef.current) return;

    // Guardar en caché local
    writeVersionedStorage(ACTA_DRAFT_STORAGE_CONFIG, formData);

    if (!currentUser?.email) return;

    setCloudSyncStatus('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(async () => {
      const ok = await ActaCloudService.saveDraftToCloud({
        formData,
        userEmail: currentUser.email!,
        userId: currentUser?.id
      });
      setCloudSyncStatus(ok ? 'synced' : 'error');
    }, 1500);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [formData, currentUser?.email, currentUser?.id]);

  // Guardar en historial (Nube + Local)
  const saveActaToHistorial = useCallback((data: ActaEntregaData) => {
    if (!data.destinatario && (!data.paquetes || data.paquetes.length === 0)) return;

    const newItem: ActaHistorialItem = {
      ...data,
      id: `acta-${Date.now()}`,
      creadoEn: new Date().toISOString(),
      operadorNombre: currentUser?.nombre || 'Operador Logístico',
      operadorEmail: currentUser?.email || ''
    };

    setHistorial(prev => {
      const updated = [newItem, ...prev.filter(x => x.id !== newItem.id)].slice(0, 30);
      writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, updated);
      return updated;
    });

    // Guardar en Supabase permanente
    ActaCloudService.saveActaToCloud({
      data,
      operadorNombre: currentUser?.nombre,
      operadorEmail: currentUser?.email,
      operadorId: currentUser?.id
    }).catch(err => console.warn('Error guardando acta en nube:', err));
  }, [currentUser?.nombre, currentUser?.email, currentUser?.id]);

  // Actualizar un campo del formulario
  const updateField = useCallback(<K extends keyof ActaEntregaData>(field: K, value: ActaEntregaData[K]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  }, []);

  // Seleccionar un cliente existente y autocompletar destinatario
  const handleSelectCliente = useCallback((cliente: Cliente) => {
    const fullName = `${cliente.nombre} ${cliente.apellido || ''}`.trim();
    setFormData(prev => ({
      ...prev,
      destinatario: fullName,
      recibidoPorNombre: prev.recibidoPorNombre || fullName,
      recibidoPorDni: prev.recibidoPorDni || cliente.documentoIdentidad || ''
    }));

    // Buscar si el cliente tiene paquetes en almacén
    const clientPkgs = paquetesAlmacen.filter(p => {
      const clientDocMatch = Boolean(cliente.documentoIdentidad && (p as any).cliente?.documentoIdentidad === cliente.documentoIdentidad);
      const clientIdMatch = Boolean(p.clienteId && p.clienteId === cliente.id);
      const nameMatch = Boolean(p.nombreConsignatario && p.nombreConsignatario.toLowerCase().includes(cliente.nombre.toLowerCase()));
      return clientDocMatch || clientIdMatch || nameMatch;
    });

    if (clientPkgs.length > 0) {
      showToast(`Cliente seleccionado. ${clientPkgs.length} paquete(s) detectado(s) en inventario.`);
    } else {
      showToast(`Cliente seleccionado: ${fullName}`);
    }
  }, [paquetesAlmacen, showToast]);

  // Cargar automáticamente los paquetes del almacén asignados al cliente actual
  const handleLoadWarehousePackagesForClient = useCallback(() => {
    if (!formData.destinatario) {
      showToast('Por favor escribe o selecciona un destinatario primero.');
      return;
    }

    const term = formData.destinatario.toLowerCase().trim();
    const matches = paquetesAlmacen.filter(p => {
      const name = (p.nombreConsignatario || '').toLowerCase();
      const wr = (p.numeroReciboBodega || '').toLowerCase();
      return name.includes(term) || term.includes(name) || wr.includes(term);
    });

    if (matches.length === 0) {
      showToast(`No se encontraron paquetes en inventario para "${formData.destinatario}".`);
      return;
    }

    const codes = matches.map(m => m.numeroReciboBodega).filter(Boolean);
    setFormData(prev => {
      const combined = Array.from(new Set([...prev.paquetes, ...codes]));
      const limited = combined.slice(0, 100);
      if (combined.length > 100) {
        showToast(`Se añadieron ${limited.length} paquetes (límite máximo de 100 alcanzado).`);
      } else {
        showToast(`Se añadieron ${codes.length} paquetes desde el inventario.`);
      }
      return {
        ...prev,
        paquetes: limited
      };
    });
  }, [formData.destinatario, paquetesAlmacen, showToast]);

  // Agregar un paquete individualmente (hasta 100 máx)
  const handleAddSinglePackage = useCallback(() => {
    const code = singlePackageInput.trim().toUpperCase();
    if (!code) return;

    setFormData(prev => {
      if (prev.paquetes.length >= 100) {
        showToast('Límite alcanzado: máximo 100 paquetes permitidos por acta.');
        return prev;
      }
      return {
        ...prev,
        paquetes: [...prev.paquetes, code]
      };
    });

    setSinglePackageInput('');
  }, [singlePackageInput, showToast]);

  // Pegado masivo de códigos WR / Trackings (hasta 100 paquetes, permite duplicados multulto)
  const handleProcessPasteText = useCallback(() => {
    if (!rawPasteText.trim()) return;

    // Extraer códigos separados por salto de línea, coma, punto y coma o espacio
    const extracted = rawPasteText
      .split(/[\r\n,;\t]+/)
      .map(line => line.trim().toUpperCase())
      .filter(line => line.length > 0);

    if (extracted.length === 0) {
      showToast('No se detectaron códigos válidos en el texto.');
      return;
    }

    // Detectar si hay códigos repetidos en el bloque pegado para informar con total precisión
    const counts = new Map<string, number>();
    extracted.forEach(c => counts.set(c, (counts.get(c) || 0) + 1));
    const repeated = Array.from(counts.entries())
      .filter(([_, count]) => count > 1)
      .map(([code, count]) => `${code} (${count}x)`);

    setFormData(prev => {
      // Permitir todos los paquetes pegados (soporta bultos múltiples con la misma guía)
      const combined = [...prev.paquetes, ...extracted];
      if (combined.length > 100) {
        const sliced = combined.slice(0, 100);
        showToast(`Se agregaron 100 paquetes (límite máximo alcanzado, ${combined.length - 100} excedentes omitidos).`);
        return {
          ...prev,
          paquetes: sliced
        };
      }

      if (repeated.length > 0) {
        showToast(`Se agregaron los ${extracted.length} paquetes (atención: ${repeated.join(', ')} vienen repetidos en el Excel).`);
      } else {
        showToast(`Se agregaron ${extracted.length} códigos de paquetes (${combined.length} en total).`);
      }

      return {
        ...prev,
        paquetes: combined
      };
    });

    setRawPasteText('');
  }, [rawPasteText, showToast]);

  // Eliminar duplicados si el usuario desea unificar códigos repetidos
  const handleDeduplicatePackages = useCallback(() => {
    setFormData(prev => {
      const unique = Array.from(new Set(prev.paquetes));
      const removed = prev.paquetes.length - unique.length;
      if (removed > 0) {
        showToast(`Se unificaron ${removed} códigos duplicados.`);
      } else {
        showToast('No hay códigos duplicados en la lista.');
      }
      return {
        ...prev,
        paquetes: unique
      };
    });
  }, [showToast]);

  // Eliminar un paquete de la lista
  const handleRemovePackage = useCallback((index: number) => {
    setFormData(prev => ({
      ...prev,
      paquetes: prev.paquetes.filter((_, i) => i !== index)
    }));
  }, []);

  // Limpiar lista de paquetes
  const handleClearPackages = useCallback(() => {
    setFormData(prev => ({ ...prev, paquetes: [] }));
    showToast('Lista de paquetes vaciada.');
  }, [showToast]);

  // Limpiar formulario completo a valores por defecto
  const handleResetForm = useCallback(() => {
    setFormData({
      ...DEFAULT_ACTA_DATA,
      fecha: getTodayFormatted(),
      destinatario: '',
      paquetes: [],
      recibidoPorNombre: '',
      recibidoPorDni: ''
    });
    setRawPasteText('');
    setSinglePackageInput('');
    removeVersionedStorage(STORAGE_KEY_DRAFT);
    if (currentUser?.email) {
      ActaCloudService.clearDraftFromCloud(currentUser.email).catch(() => {});
    }
    showToast('Formulario restablecido.');
  }, [currentUser?.email, showToast]);

  // Cargar acta guardada desde historial
  const handleRestoreFromHistorial = useCallback((item: ActaHistorialItem) => {
    setFormData({
      fecha: item.fecha || getTodayFormatted(),
      remitente: item.remitente || 'AMEX COURRIER',
      destinatario: item.destinatario || '',
      paquetes: [...(item.paquetes || [])],
      cargoTexto: item.cargoTexto || DEFAULT_ACTA_DATA.cargoTexto,
      recibidoPorNombre: item.recibidoPorNombre || '',
      recibidoPorDni: item.recibidoPorDni || '',
      recibidoPorFecha: item.recibidoPorFecha || '',
      recibidoPorHora: item.recibidoPorHora || '',
      logoStyle: item.logoStyle || 'clean'
    });
    setIsHistorialOpen(false);
    showToast(`Acta de "${item.destinatario || 'Cliente'}" cargada.`);
  }, [showToast]);

  // Borrar elemento del historial
  const handleDeleteHistorialItem = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistorial(prev => {
      const updated = prev.filter(x => x.id !== id);
      writeVersionedStorage(ACTA_HISTORIAL_STORAGE_CONFIG, updated);
      return updated;
    });
    ActaCloudService.deleteActaFromCloud(id).catch(() => {});
    showToast('Acta eliminada del historial.');
  }, [showToast]);

  // Acción: Impresión directa del navegador
  const handlePrint = useCallback(() => {
    saveActaToHistorial(formData);
    window.print();
  }, [formData, saveActaToHistorial]);

  // Acción: Exportar PDF
  const handleExportPdf = useCallback(async () => {
    try {
      setIsExporting(true);
      saveActaToHistorial(formData);
      await generateActaEntregaPdf(formData);
      showToast('¡PDF del Acta de Entrega generado y descargado!');
    } catch (err) {
      console.error(err);
      showToast('Error al generar el archivo PDF.');
    } finally {
      setIsExporting(false);
    }
  }, [formData, saveActaToHistorial, showToast]);

  // Acción: Exportar Word (.docx)
  const handleExportDocx = useCallback(async () => {
    try {
      setIsExporting(true);
      saveActaToHistorial(formData);
      await generateActaEntregaDocx(formData);
      showToast('¡Documento Word (.docx) generado y descargado!');
    } catch (err) {
      console.error(err);
      showToast('Error al exportar documento Word.');
    } finally {
      setIsExporting(false);
    }
  }, [formData, saveActaToHistorial, showToast]);

  return {
    formData,
    rawPasteText,
    setRawPasteText,
    singlePackageInput,
    setSinglePackageInput,
    toastMessage,
    isExporting,
    historial,
    isHistorialOpen,
    setIsHistorialOpen,
    updateField,
    handleSelectCliente,
    handleLoadWarehousePackagesForClient,
    handleAddSinglePackage,
    handleProcessPasteText,
    handleRemovePackage,
    handleClearPackages,
    handleDeduplicatePackages,
    handleResetForm,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handlePrint,
    handleExportPdf,
    handleExportDocx,
    cloudSyncStatus
  };
}
