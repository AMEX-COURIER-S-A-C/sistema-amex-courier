import { useState, useEffect, useCallback, useRef } from 'react';
import { InvoiceData, InvoiceItem, INITIAL_INVOICE_DATA, CloudSyncStatus, getTodayInvoiceDate } from '../types';
import { generateInvoiceDocx } from '../services/invoiceDocxExporter';
import { generateInvoicePdf, printInvoicePdf } from '../services/invoicePdfExporter';
import { InvoiceCloudService } from '../services/invoiceCloud.service';
import { parseMoneyOrZero, roundMoney } from '@/lib/utils/money';
import { confirmDialog, alertDialog } from '@/lib/dialog';
import { z } from 'zod';
import {
  readVersionedStorage,
  writeVersionedStorage,
  removeVersionedStorage,
} from '@/lib/storage/versionedStorage';

const STORAGE_KEY_CURRENT = 'amex_invoice_current_draft';
const STORAGE_KEY_HISTORY = 'amex_invoice_history_list';

const InvoiceItemSchema: z.ZodType<InvoiceItem> = z.object({
  id: z.string(),
  name: z.string(),
  quantity: z.union([z.number(), z.string()]),
  unitPrice: z.union([z.number(), z.string()]),
  total: z.union([z.number(), z.string()]),
});

const InvoiceDataSchema: z.ZodType<InvoiceData> = z.object({
  id: z.string().optional(),
  invoiceNumber: z.string(),
  billToName: z.string(),
  shipToName: z.string(),
  consigneeDni: z.string().optional(),
  tracking: z.string().optional(),
  items: z.array(InvoiceItemSchema),
  invoiceAmount: z.union([z.number(), z.string()]),
  companyName: z.string(),
  companyAddress: z.string(),
  companyCityPhone: z.string(),
  invoiceDate: z.string(),
  paymentTerms: z.string(),
  invoiceDueDate: z.string(),
  createdBy: z.string(),
  savedAt: z.string().optional(),
});

const INVOICE_DRAFT_STORAGE_CONFIG = {
  key: STORAGE_KEY_CURRENT,
  version: 1,
  schema: InvoiceDataSchema,
};

const INVOICE_HISTORY_STORAGE_CONFIG = {
  key: STORAGE_KEY_HISTORY,
  version: 1,
  schema: z.array(InvoiceDataSchema),
};

export function useInvoice(currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null) {
  const [invoiceData, setInvoiceData] = useState<InvoiceData>(INITIAL_INVOICE_DATA);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [historial, setHistorial] = useState<InvoiceData[]>([]);
  const [isHistorialOpen, setIsHistorialOpen] = useState<boolean>(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState<boolean>(false);
  const [pasteRawText, setPasteRawText] = useState<string>('');
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('synced');

  const isHydratedRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Cargar borrador y lista de historial al iniciar (Nube -> Fallback: Local)
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      // 1. Cargar historial desde la nube
      try {
        const cloudHist = await InvoiceCloudService.fetchHistorialFromCloud(30);
        if (isMounted && cloudHist.length > 0) {
          setHistorial(cloudHist);
          writeVersionedStorage(INVOICE_HISTORY_STORAGE_CONFIG, cloudHist);
        } else {
          const savedHistory = readVersionedStorage(INVOICE_HISTORY_STORAGE_CONFIG, []);
          if (isMounted && savedHistory.length > 0) {
            setHistorial(savedHistory);
          }
        }
      } catch {
        const savedHistory = readVersionedStorage(INVOICE_HISTORY_STORAGE_CONFIG, []);
        if (isMounted && savedHistory.length > 0) {
          setHistorial(savedHistory);
        }
      }

      // 2. Cargar borrador de la nube si está logueado (siempre con fecha actual del momento)
      const today = getTodayInvoiceDate();
      if (currentUser?.email) {
        setCloudSyncStatus('saving');
        const cloudDraft = await InvoiceCloudService.loadDraftFromCloud(currentUser.email);
        if (isMounted && cloudDraft && cloudDraft.invoiceNumber) {
          const freshDraft: InvoiceData = {
            ...cloudDraft,
            invoiceDate: today,
            invoiceDueDate: today,
          };
          setInvoiceData(freshDraft);
          writeVersionedStorage(INVOICE_DRAFT_STORAGE_CONFIG, freshDraft);
          setCloudSyncStatus('synced');
          isHydratedRef.current = true;
          return;
        }
      }

      // Fallback a localStorage (siempre con fecha actual del momento)
      const savedDraft = readVersionedStorage<InvoiceData | null>(
        { ...INVOICE_DRAFT_STORAGE_CONFIG, schema: InvoiceDataSchema.nullable() },
        null
      );
      if (isMounted && savedDraft && savedDraft.invoiceNumber) {
        setInvoiceData({
          ...savedDraft,
          invoiceDate: today,
          invoiceDueDate: today,
        });
      } else if (isMounted) {
        setInvoiceData((prev) => ({
          ...prev,
          invoiceDate: today,
          invoiceDueDate: today,
        }));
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

  // Guardar automáticamente borrador actual (Local + Nube debounced)
  useEffect(() => {
    if (!isHydratedRef.current) return;

    writeVersionedStorage(INVOICE_DRAFT_STORAGE_CONFIG, invoiceData);

    if (!currentUser?.email) return;

    setCloudSyncStatus('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(async () => {
      const ok = await InvoiceCloudService.saveDraftToCloud({
        invoiceData,
        userEmail: currentUser.email!,
        userId: currentUser?.id
      });
      setCloudSyncStatus(ok ? 'synced' : 'error');
    }, 1500);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [invoiceData, currentUser?.email, currentUser?.id]);

  // Recalcular suma total a partir de los ítems (soporta separadores de miles "$1,250.00")
  const recalculateGrandTotal = (items: InvoiceItem[]): string => {
    const sum = items.reduce((acc, curr) => {
      return acc + parseMoneyOrZero(curr.total);
    }, 0);
    return roundMoney(sum).toFixed(2);
  };

  // 1. Modificar Invoice Number
  const updateInvoiceNumber = (num: string) => {
    setInvoiceData(prev => ({ ...prev, invoiceNumber: num }));
  };

  // Modificar Invoice Date y Invoice Due Date
  const updateInvoiceDate = (date: string) => {
    setInvoiceData(prev => ({ ...prev, invoiceDate: date }));
  };

  const updateInvoiceDueDate = (date: string) => {
    setInvoiceData(prev => ({ ...prev, invoiceDueDate: date }));
  };

  // Botón para colocar la fecha de hoy automáticamente (hora Perú)
  const setTodayDates = () => {
    const todayFormatted = getTodayInvoiceDate();
    setInvoiceData(prev => ({
      ...prev,
      invoiceDate: todayFormatted,
      invoiceDueDate: todayFormatted
    }));
    showToast(`Fechas actualizadas a hoy: ${todayFormatted}`);
  };

  // Generar número correlativo aleatorio si se desea (ej: I000430460)
  const generateRandomInvoiceNumber = () => {
    const rand = Math.floor(100000000 + Math.random() * 900000000);
    const newNum = `I${rand}`;
    setInvoiceData(prev => ({ ...prev, invoiceNumber: newNum }));
    showToast(`Nuevo N° de Factura: ${newNum}`);
  };

  // 2. Modificar Bill To
  const updateBillTo = (name: string) => {
    setInvoiceData(prev => ({ ...prev, billToName: name }));
  };

  // 3. Modificar Ship To
  const updateShipTo = (name: string) => {
    setInvoiceData(prev => ({ ...prev, shipToName: name }));
  };

  // Botón rápido: Copiar Bill To a Ship To
  const copyBillToToShipTo = () => {
    setInvoiceData(prev => ({ ...prev, shipToName: prev.billToName }));
    showToast('Nombre de "Bill To" copiado a "Ship To"');
  };

  // 4. Modificar Ítems
  const addItem = () => {
    const newItem: InvoiceItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      name: '',
      quantity: 1,
      unitPrice: '',
      total: ''
    };
    setInvoiceData(prev => ({
      ...prev,
      items: [...prev.items, newItem]
    }));
  };

  const removeItem = (id: string) => {
    setInvoiceData(prev => {
      const nextItems = prev.items.filter(item => item.id !== id);
      const newAmount = recalculateGrandTotal(nextItems);
      return {
        ...prev,
        items: nextItems,
        invoiceAmount: newAmount
      };
    });
  };

  const updateItem = (
    id: string,
    field: 'name' | 'quantity' | 'unitPrice' | 'total',
    value: string | number
  ) => {
    setInvoiceData(prev => {
      const updatedItems = prev.items.map(item => {
        if (item.id !== id) return item;

        const updated = { ...item, [field]: value };

        // Si se cambia la cantidad o el precio unitario, recalcular siempre el total (incluye 0/vacío)
        if (field === 'quantity' || field === 'unitPrice') {
          const qty = parseMoneyOrZero(field === 'quantity' ? value : item.quantity);
          const price = parseMoneyOrZero(field === 'unitPrice' ? value : item.unitPrice);
          updated.total = qty > 0 && price > 0 ? roundMoney(qty * price).toFixed(2) : '0.00';
        }

        return updated;
      });

      // Recalcular el invoiceAmount automáticamente
      const newGrandTotal = recalculateGrandTotal(updatedItems);

      return {
        ...prev,
        items: updatedItems,
        invoiceAmount: newGrandTotal
      };
    });
  };

  // 5. Modificar Invoice Amount directamente (override manual)
  const updateInvoiceAmount = (amount: string | number) => {
    setInvoiceData(prev => ({ ...prev, invoiceAmount: amount }));
  };

  // Pegado rápido masivo desde Excel o texto copiado
  const handleProcessPasteText = (text: string) => {
    if (!text || !text.trim()) return;

    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const newItems: InvoiceItem[] = [];

    lines.forEach((line, idx) => {
      // Separar por tabulaciones (Excel) o comas o múltiples espacios
      let parts = line.split('\t');
      if (parts.length === 1 && line.includes(',')) {
        parts = line.split(',');
      } else if (parts.length === 1 && line.includes(';')) {
        parts = line.split(';');
      }

      const p0 = parts[0]?.trim() || '';
      const p1 = parts[1]?.trim() || '1';
      const p2 = parts[2]?.trim() || '';
      const p3 = parts[3]?.trim() || '';

      const qty = parseMoneyOrZero(p1, 1) || 1;
      const unitPrice = parseMoneyOrZero(p2);
      const rowTotal = p3
        ? parseMoneyOrZero(p3)
        : unitPrice > 0
        ? roundMoney(qty * unitPrice)
        : 0;

      newItems.push({
        id: `paste-${Date.now()}-${idx}`,
        name: p0.toUpperCase(),
        quantity: qty,
        unitPrice: unitPrice > 0 ? unitPrice.toFixed(2) : '',
        total: rowTotal > 0 ? rowTotal.toFixed(2) : ''
      });
    });

    if (newItems.length > 0) {
      setInvoiceData(prev => {
        const nextItems = [...prev.items, ...newItems];
        return {
          ...prev,
          items: nextItems,
          invoiceAmount: recalculateGrandTotal(nextItems)
        };
      });
      showToast(`${newItems.length} ítems agregados con éxito.`);
      setPasteRawText('');
      setIsPasteModalOpen(false);
      return true;
    }
    return false;
  };

  // Pegado directo con 1 solo clic desde el portapapeles del sistema
  const handleDirectPasteFromClipboard = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          const success = handleProcessPasteText(text);
          if (success) return;
        } else {
          showToast('El portapapeles está vacío. Copia celdas de Excel primero.');
          return;
        }
      }
      // Si el portapapeles no tiene formato reconocible o falla el acceso directo, abrir modal como alternativa
      setIsPasteModalOpen(true);
    } catch {
      // Si el navegador deniega permisos de lectura directa, abrir el modal de respaldo
      setIsPasteModalOpen(true);
    }
  };

  // Limpiar todos los ítems directamente sin confirmación
  const handleClearItems = () => {
    setInvoiceData(prev => ({
      ...prev,
      items: [],
      invoiceAmount: '0.00'
    }));
    showToast('Ítems eliminados');
  };

  const handleClearRecipients = () => {
    setInvoiceData(prev => ({
      ...prev,
      billToName: '',
      shipToName: ''
    }));
    showToast('Destinatarios eliminados');
  };

  // Restaurar ejemplo inicial
  const handleResetToDefault = async () => {
    const confirmed = await confirmDialog({
      title: 'Restaurar valores de factura',
      message: '¿Restaurar valores de la factura al ejemplo original del Word?',
      confirmText: 'Sí, restaurar',
      variant: 'warning'
    });
    if (confirmed) {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      const today = getTodayInvoiceDate();
      const resetState = {
        ...INITIAL_INVOICE_DATA,
        invoiceDate: today,
        invoiceDueDate: today,
        items: INITIAL_INVOICE_DATA.items.map(it => ({ ...it, id: `it-${Math.random()}` }))
      };
      setInvoiceData(resetState);
      removeVersionedStorage(STORAGE_KEY_CURRENT);
      if (currentUser?.email) {
        InvoiceCloudService.clearDraftFromCloud(currentUser.email).catch(() => {});
      }
      showToast('Factura restablecida al ejemplo original');
    }
  };

  // Guardar en Historial (Local + Nube)
  const handleSaveToHistorial = () => {
    const record: InvoiceData = {
      ...invoiceData,
      savedAt: new Date().toLocaleString()
    };
    const nextHist = [record, ...historial.slice(0, 24)]; // Mantener últimos 25
    setHistorial(nextHist);
    writeVersionedStorage(INVOICE_HISTORY_STORAGE_CONFIG, nextHist);

    // Guardar en Supabase permanente
    InvoiceCloudService.saveInvoiceToCloud({
      data: record,
      operadorNombre: currentUser?.nombre,
      operadorEmail: currentUser?.email,
      operadorId: currentUser?.id
    }).catch(err => console.warn('Error guardando invoice en nube:', err));

    showToast('Factura guardada en el historial');
  };

  // Restaurar desde Historial
  const handleRestoreFromHistorial = (item: InvoiceData) => {
    setInvoiceData({ ...item });
    setIsHistorialOpen(false);
    showToast(`Factura ${item.invoiceNumber} cargada con éxito`);
  };

  // Eliminar del Historial
  const handleDeleteHistorialItem = (index: number) => {
    const itemToDelete = historial[index];
    const nextHist = historial.filter((_, i) => i !== index);
    setHistorial(nextHist);
    writeVersionedStorage(INVOICE_HISTORY_STORAGE_CONFIG, nextHist);

    // Borrar en nube únicamente por UUID real (evita eliminar facturas distintas con mismo invoiceNumber)
    if (itemToDelete?.id && /^[0-9a-f-]{36}$/i.test(itemToDelete.id)) {
      InvoiceCloudService.deleteInvoiceFromCloud(itemToDelete.id).catch(() => {});
    }
  };

  // Exportar a Word (.docx)
  const handleExportDocx = async () => {
    try {
      setIsExporting(true);
      await generateInvoiceDocx(invoiceData);
      handleSaveToHistorial();
      showToast('¡Documento Word (.docx) generado y descargado!');
    } catch (err) {
      console.error('Error al exportar DOCX:', err);
      await alertDialog({
        title: 'Error de exportación',
        message: 'Hubo un error al generar el archivo Word. Por favor intenta nuevamente.',
        variant: 'danger'
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Exportar a PDF
  const handleExportPdf = async () => {
    try {
      setIsExporting(true);
      await generateInvoicePdf(invoiceData);
      handleSaveToHistorial();
      showToast('¡Documento PDF generado y descargado!');
    } catch (err) {
      console.error('Error al exportar PDF:', err);
      await alertDialog({
        title: 'Error de exportación',
        message: 'Hubo un error al generar el archivo PDF.',
        variant: 'danger'
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Imprimir Hoja A4 mediante PDF vectorial (0 encabezados automáticos del navegador)
  const handlePrint = async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      await printInvoicePdf(invoiceData);
      handleSaveToHistorial();
    } catch (err) {
      console.error('Error al imprimir factura:', err);
      await alertDialog({
        title: 'Error de impresión',
        message: 'Hubo un error al preparar la impresión de la factura. Por favor intenta nuevamente.',
        variant: 'danger'
      });
    } finally {
      setIsExporting(false);
    }
  };

  return {
    invoiceData,
    toastMessage,
    isExporting,
    historial,
    isHistorialOpen,
    setIsHistorialOpen,
    isPasteModalOpen,
    setIsPasteModalOpen,
    pasteRawText,
    setPasteRawText,
    updateInvoiceNumber,
    generateRandomInvoiceNumber,
    updateInvoiceDate,
    updateInvoiceDueDate,
    setTodayDates,
    updateBillTo,
    updateShipTo,
    copyBillToToShipTo,
    addItem,
    removeItem,
    updateItem,
    updateInvoiceAmount,
    handleProcessPasteText,
    handleDirectPasteFromClipboard,
    handleClearItems,
    handleClearRecipients,
    handleResetToDefault,
    handleSaveToHistorial,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handleExportDocx,
    handleExportPdf,
    handlePrint,
    cloudSyncStatus
  };
}
