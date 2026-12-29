'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clipboard,
  ClipboardPaste,
  Eye,
  GripVertical,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  X
} from 'lucide-react';
import type { Cliente, Paquete } from '@/types';
import type {
  ActualizarRutaInput,
  CrearParadaInput,
  CrearRutaInput,
  DespachoRuta,
  DespachoRutaConParadas,
  MonedaCobro,
  ParadaReprogramableItem,
  SugerenciaParadaAutocompletado
} from '@/types/despacho';
import {
  parseQuickPasteRows,
  parseWrAndBultos
} from '@/lib/utils/phoneUtils';
import {
  calculateCobroTotalsByCurrency,
  consolidateRutaParadas,
  formatCobroSummary
} from '@/lib/utils/rutaAiMerge';
import {
  agruparParadasPorDistrito,
  buscarSugerenciasParadas,
  getChoferMemoryMap,
  getLimaDateString,
  HistorialParadaMinima,
  normalizeNameKey,
  paradaToBuilderInput,
  saveChoferMemory
} from '../utils/despachoHelpers';
import { despachoService } from '../services/despacho.service';
import DistrictSearchSelect from './DistrictSearchSelect';
import AmexitoAiRutaPanel, {
  AmexitoRutaImageItem,
  processImageFilesForRutaAi
} from './AmexitoAiRutaPanel';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

interface UsuarioChofer {
  id: string;
  nombre_completo: string;
  email: string;
  rol_nombre?: string;
}

interface RutaBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveRuta: (ruta: CrearRutaInput, paradas: CrearParadaInput[]) => Promise<unknown>;
  onUpdateRuta?: (
    rutaId: string,
    ruta: ActualizarRutaInput,
    paradas: CrearParadaInput[]
  ) => Promise<unknown>;
  editingRuta?: DespachoRutaConParadas | null;
  rutasExistentes?: DespachoRuta[];
  clientes?: Cliente[];
  paquetes?: Paquete[];
}

function createEmptyParada(): CrearParadaInput {
  return {
    destinatario: '',
    wrCodes: '',
    bultos: '1 CJ',
    wrBultos: '1 CJ',
    direccion: '',
    distrito: 'MIRAFLORES',
    telefono: '',
    montoCobro: 0,
    monedaCobro: 'PEN'
  };
}

export default function RutaBuilderModal({
  isOpen,
  onClose,
  onSaveRuta,
  onUpdateRuta,
  editingRuta = null,
  rutasExistentes = [],
  clientes = [],
  paquetes = []
}: RutaBuilderModalProps) {
  useMobileOverlayLock(isOpen, { onEscape: onClose });

  const isEditMode = Boolean(editingRuta?.id);

  // Cabecera de ruta
  const [choferNombre, setChoferNombre] = useState('');
  const [choferTelefono, setChoferTelefono] = useState('');
  const [vehiculoPlaca, setVehiculoPlaca] = useState('CFM-085');
  const [fechaDespacho, setFechaDespacho] = useState(() => getLimaDateString());
  const [notas, setNotas] = useState('');

  // Usuarios del sistema
  const [usuariosSistema, setUsuariosSistema] = useState<UsuarioChofer[]>([]);
  const [isLoadingUsuarios, setIsLoadingUsuarios] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [isCustomChofer, setIsCustomChofer] = useState(false);

  // Paradas
  const [paradas, setParadas] = useState<CrearParadaInput[]>([createEmptyParada()]);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);

  // Quick paste Excel
  const [showPasteArea, setShowPasteArea] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState('');

  // AMEXito IA
  const [showAmexitoAi, setShowAmexitoAi] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiImages, setAiImages] = useState<AmexitoRutaImageItem[]>([]);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [aiErrorMsg, setAiErrorMsg] = useState('');
  const [lastAiSnapshot, setLastAiSnapshot] = useState<CrearParadaInput[] | null>(null);

  // Jalar reprogramados
  const [showReprogramados, setShowReprogramados] = useState(false);
  const [reprogramables, setReprogramables] = useState<ParadaReprogramableItem[]>([]);
  const [isLoadingReprogramables, setIsLoadingReprogramables] = useState(false);
  const [selectedReprogramableIds, setSelectedReprogramableIds] = useState<Record<string, boolean>>({});

  // Autocompletado inteligente
  const [historialParadas, setHistorialParadas] = useState<HistorialParadaMinima[]>([]);
  const [activeAutocompleteRow, setActiveAutocompleteRow] = useState<number | null>(null);

  // Preview plegable en PC + tabs en móvil
  const [showPreviewPane, setShowPreviewPane] = useState(false);
  const [activeTabBuilder, setActiveTabBuilder] = useState<'editor' | 'preview'>('editor');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const choferMemoryMap = useMemo(
    () => getChoferMemoryMap(rutasExistentes),
    [rutasExistentes]
  );

  // Inicializar o limpiar estado al abrir / cambiar ruta en edición
  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg('');
    setFeedbackMsg(null);
    setShowPasteArea(false);
    setShowAmexitoAi(false);
    setShowReprogramados(false);
    setLastAiSnapshot(null);
    setActiveTabBuilder('editor');
    setActiveAutocompleteRow(null);

    if (editingRuta) {
      setChoferNombre(editingRuta.choferNombre || '');
      const mem = choferMemoryMap[normalizeNameKey(editingRuta.choferNombre)];
      setChoferTelefono(editingRuta.choferTelefono || mem?.telefono || '');
      setVehiculoPlaca(editingRuta.vehiculoPlaca || mem?.placa || 'CFM-085');
      setFechaDespacho(editingRuta.fechaDespacho || getLimaDateString());
      setNotas(editingRuta.notas || '');
      setParadas(
        editingRuta.paradas.length > 0
          ? editingRuta.paradas.map(paradaToBuilderInput)
          : [createEmptyParada()]
      );
    } else {
      setChoferNombre('');
      setChoferTelefono('');
      setVehiculoPlaca('CFM-085');
      setFechaDespacho(getLimaDateString());
      setNotas('');
      setSelectedUserId('');
      setIsCustomChofer(false);
      setParadas([createEmptyParada()]);
    }
  }, [isOpen, editingRuta, choferMemoryMap]);

  // Cargar usuarios + historial reciente para autocompletado al abrir
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setIsLoadingUsuarios(true);

    Promise.all([
      despachoService.getUsuariosChoferes(),
      despachoService.getHistorialParadasRecientes(120)
    ])
      .then(([users, hist]) => {
        if (!isMounted) return;
        setUsuariosSistema(users);
        setHistorialParadas(hist);
        setIsLoadingUsuarios(false);

        const currentName = editingRuta?.choferNombre?.trim() || '';
        if (currentName) {
          const match = users.find(
            u => u.nombre_completo.toLowerCase() === currentName.toLowerCase()
          );
          if (match) {
            setSelectedUserId(match.id);
            setIsCustomChofer(false);
          } else {
            setSelectedUserId('__custom__');
            setIsCustomChofer(true);
          }
        } else if (users.length > 0) {
          const suggested =
            users.find(
              u =>
                u.nombre_completo.toLowerCase().includes('angel') ||
                (u.rol_nombre && u.rol_nombre.toLowerCase().includes('almacen'))
            ) || users[0];
          if (suggested) {
            setSelectedUserId(suggested.id);
            setChoferNombre(suggested.nombre_completo);
            const mem = choferMemoryMap[normalizeNameKey(suggested.nombre_completo)];
            if (mem?.telefono) setChoferTelefono(mem.telefono);
            if (mem?.placa) setVehiculoPlaca(mem.placa);
          }
        }
      })
      .catch(err => {
        console.warn('Error cargando datos del constructor:', err);
        if (isMounted) setIsLoadingUsuarios(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, editingRuta, choferMemoryMap]);

  const applyChoferMemoryIfAvailable = (nombre: string) => {
    const mem = choferMemoryMap[normalizeNameKey(nombre)];
    if (!mem) return;
    if (mem.telefono) setChoferTelefono(mem.telefono);
    if (mem.placa) setVehiculoPlaca(mem.placa);
  };

  const handleChoferSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedUserId(val);

    if (val === '__custom__') {
      setIsCustomChofer(true);
    } else {
      setIsCustomChofer(false);
      const found = usuariosSistema.find(u => u.id === val);
      if (found) {
        setChoferNombre(found.nombre_completo);
        applyChoferMemoryIfAvailable(found.nombre_completo);
      }
    }
  };

  if (!isOpen) return null;

  const handleAddFila = () => {
    setParadas(prev => [...prev, createEmptyParada()]);
  };

  const handleUpdateFila = (
    index: number,
    field: keyof CrearParadaInput,
    value: string | number | undefined
  ) => {
    setParadas(prev =>
      prev.map((p, idx) => {
        if (idx !== index) return p;
        const updated = { ...p, [field]: value };
        if (field === 'bultos' || field === 'wrCodes') {
          const wrCodes = String(updated.wrCodes || '').trim();
          const bultos = String(updated.bultos || '').trim();
          updated.wrBultos = wrCodes
            ? (bultos && bultos !== '1 CJ' ? `${wrCodes} · ${bultos}` : wrCodes)
            : (bultos || '1 CJ');
        }
        return updated;
      })
    );
  };

  const handleWrChange = (index: number, val: string) => {
    const parsed = parseWrAndBultos(val);
    setParadas(prev =>
      prev.map((p, idx) => {
        if (idx !== index) return p;
        const currentBultos = (p.bultos || '').trim();
        const shouldAutoUpdateBultos =
          !currentBultos || currentBultos === '1 CJ' || /^\d+\s*CJS?$/i.test(currentBultos);
        const newBultos =
          shouldAutoUpdateBultos && parsed.bultos ? parsed.bultos : (p.bultos || '1 CJ');
        return {
          ...p,
          wrCodes: val,
          bultos: newBultos,
          wrBultos: val
        };
      })
    );
  };

  const handleWrBlur = (index: number) => {
    setParadas(prev =>
      prev.map((p, idx) => {
        if (idx !== index) return p;
        const raw = (p.wrCodes || p.wrBultos || '').trim();
        if (!raw) return p;
        const parsed = parseWrAndBultos(raw);
        if (parsed.wrs.length > 0) {
          const normalized = parsed.normalizedWrs;
          const currentBultos = (p.bultos || '').trim();
          const shouldAutoUpdateBultos =
            !currentBultos || currentBultos === '1 CJ' || /^\d+\s*CJS?$/i.test(currentBultos);
          const finalBultos = shouldAutoUpdateBultos ? parsed.bultos : (p.bultos || '1 CJ');
          const finalWrBultos =
            finalBultos && finalBultos !== '1 CJ'
              ? `${normalized} · ${finalBultos}`
              : normalized;
          return {
            ...p,
            wrCodes: normalized,
            bultos: finalBultos,
            wrBultos: finalWrBultos
          };
        }
        return p;
      })
    );
  };

  const handleRemoveFila = (index: number) => {
    setParadas(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleMoveFila = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= paradas.length) return;
    setParadas(prev => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleDropRow = (targetIdx: number) => {
    if (draggedIdx === null || draggedIdx === targetIdx) {
      setDraggedIdx(null);
      return;
    }
    setParadas(prev => {
      const next = [...prev];
      const [moved] = next.splice(draggedIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDraggedIdx(null);
  };

  const handleAgruparPorDistrito = () => {
    setLastAiSnapshot(paradas.map(p => ({ ...p })));
    setParadas(prev => agruparParadasPorDistrito(prev));
    setFeedbackMsg('Paradas ordenadas por zona y distrito de Lima/Callao.');
  };

  const handleApplySuggestion = (rowIdx: number, sug: SugerenciaParadaAutocompletado) => {
    setParadas(prev =>
      prev.map((p, idx) => {
        if (idx !== rowIdx) return p;
        const wrCodes = p.wrCodes?.trim() ? p.wrCodes : (sug.wrCodes || '');
        const bultos = p.bultos && p.bultos !== '1 CJ' ? p.bultos : (sug.bultos || '1 CJ');
        return {
          ...p,
          destinatario: sug.destinatario,
          direccion: sug.direccion || p.direccion,
          distrito: sug.distrito || p.distrito,
          telefono: sug.telefono || p.telefono,
          wrCodes,
          bultos,
          wrBultos: wrCodes
            ? (bultos && bultos !== '1 CJ' ? `${wrCodes} · ${bultos}` : wrCodes)
            : bultos
        };
      })
    );
    setActiveAutocompleteRow(null);
  };

  // Jalar No Entregados / Reprogramados
  const handleToggleReprogramados = async () => {
    const nextOpen = !showReprogramados;
    setShowReprogramados(nextOpen);
    if (nextOpen) {
      setShowPasteArea(false);
      setShowAmexitoAi(false);
      setIsLoadingReprogramables(true);
      try {
        const items = await despachoService.getParadasReprogramables(40);
        setReprogramables(items);
        setSelectedReprogramableIds({});
      } catch (err) {
        console.warn('Error cargando reprogramables:', err);
      } finally {
        setIsLoadingReprogramables(false);
      }
    }
  };

  const handleImportReprogramables = (itemsToImport: ParadaReprogramableItem[]) => {
    if (itemsToImport.length === 0) return;
    setLastAiSnapshot(paradas.map(p => ({ ...p })));

    const mapped: CrearParadaInput[] = itemsToImport.map(item => ({
      destinatario: item.destinatario,
      wrCodes: item.wrCodes,
      bultos: item.bultos || '1 CJ',
      wrBultos: item.wrBultos,
      direccion: item.direccion,
      distrito: item.distrito,
      telefono: item.telefono,
      montoCobro: item.montoCobro,
      monedaCobro: item.monedaCobro
    }));

    setParadas(prev => {
      const cleanPrev = prev.filter(
        p => p.destinatario.trim() !== '' || (p.wrCodes && p.wrCodes.trim() !== '')
      );
      return [...cleanPrev, ...mapped];
    });

    setShowReprogramados(false);
    setSelectedReprogramableIds({});
    setFeedbackMsg(`${mapped.length} parada(s) reprogramada(s) agregada(s) a la ruta.`);
  };

  // Quick Paste
  const handleProcessQuickPaste = () => {
    if (!pasteText.trim()) {
      setPasteError('Pega texto de filas copiado de Excel antes de procesar.');
      return;
    }

    const parsed = parseQuickPasteRows(pasteText);
    if (parsed.length === 0) {
      setPasteError(
        'No se reconocieron paradas válidas. Puedes pegar una columna de códigos WR, o filas con Destinatario, WRs, Dirección y Celular.'
      );
      return;
    }

    setParadas(prev => {
      const cleanPrev = prev.filter(
        p => p.destinatario.trim() !== '' || (p.wrCodes && p.wrCodes.trim() !== '')
      );
      return [...cleanPrev, ...parsed];
    });

    setPasteText('');
    setShowPasteArea(false);
    setPasteError('');
    setLastAiSnapshot(null);
    setFeedbackMsg(`${parsed.length} paradas agregadas desde el contenido pegado.`);
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  // AMEXito IA
  const handleProcessAmexitoAi = async () => {
    if (aiImages.length === 0 && !aiText.trim()) {
      setAiErrorMsg('Agrega al menos una imagen o texto con las rutas y WRs.');
      return;
    }

    try {
      setIsAiProcessing(true);
      setAiErrorMsg('');

      const result = await despachoService.parseRutaWithAi({
        text: aiText,
        images: aiImages.map(img => img.dataUrl)
      });

      if (!result.paradas || result.paradas.length === 0) {
        setAiErrorMsg('AMEXito IA no detectó paradas válidas en las imágenes o texto enviado.');
        return;
      }

      setLastAiSnapshot(paradas.map(p => ({ ...p })));

      let totalMergedWithExisting = result.stats.mergedCount;
      let finalCount = 0;

      setParadas(prev => {
        const filledPrev = prev.filter(
          p =>
            p.destinatario.trim() !== '' ||
            (p.wrCodes && p.wrCodes.trim() !== '') ||
            (p.direccion && p.direccion.trim() !== '')
        );

        if (filledPrev.length === 0) {
          finalCount = result.paradas.length;
          return result.paradas;
        }

        const combined = consolidateRutaParadas([
          ...filledPrev.map(p => ({
            destinatario: p.destinatario,
            wrCodesRaw: p.wrCodes || p.wrBultos || '',
            bultos: p.bultos || '',
            direccion: p.direccion,
            distrito: p.distrito,
            telefono: p.telefono,
            montoCobro: p.montoCobro || 0,
            monedaCobro: p.monedaCobro || 'PEN'
          })),
          ...result.paradas.map(p => ({
            destinatario: p.destinatario,
            wrCodesRaw: p.wrCodes || p.wrBultos || '',
            bultos: p.bultos || '',
            direccion: p.direccion,
            distrito: p.distrito,
            telefono: p.telefono,
            montoCobro: p.montoCobro || 0,
            monedaCobro: p.monedaCobro || 'PEN'
          }))
        ]);

        totalMergedWithExisting = result.stats.mergedCount + combined.mergedCount;
        finalCount = combined.paradas.length;
        return combined.paradas;
      });

      const mergedNote =
        totalMergedWithExisting > 0
          ? ` · ${totalMergedWithExisting} ${totalMergedWithExisting === 1 ? 'fusión' : 'fusiones'}`
          : '';
      setFeedbackMsg(
        `AMEXito IA cargó ${result.paradas.length} ${result.paradas.length === 1 ? 'parada' : 'paradas'} (${result.stats.totalWrCount} WRs detectados${mergedNote}). Total en tabla: ${finalCount}.`
      );
      setAiImages([]);
      setAiText('');
      setShowAmexitoAi(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al procesar con AMEXito IA.';
      setAiErrorMsg(msg);
    } finally {
      setIsAiProcessing(false);
    }
  };

  const handleUndoLastSnapshot = () => {
    if (!lastAiSnapshot) return;
    setParadas(lastAiSnapshot);
    setLastAiSnapshot(null);
    setFeedbackMsg('Se restauró el orden/contenido anterior de la tabla.');
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleQuickPasteOnAiButton = async (e: React.ClipboardEvent<HTMLButtonElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length === 0) return;
    e.preventDefault();
    setShowAmexitoAi(true);
    setShowPasteArea(false);
    const { items: processed, warning } = await processImageFilesForRutaAi(files, aiImages.length);
    if (processed.length > 0) setAiImages(prev => [...prev, ...processed]);
    if (warning) setAiErrorMsg(warning);
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          setPasteText(text);
          setPasteError('');
        }
      }
    } catch (err) {
      console.warn('No se pudo acceder al portapapeles:', err);
    }
  };

  const handleWrCellPaste = async (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text || !text.trim()) return;

    e.preventDefault();
    const parsed = parseWrAndBultos(text);
    if (parsed.count > 0 || parsed.bultos) {
      const normWrs = parsed.normalizedWrs;
      const currentBultos = (paradas[index]?.bultos || '').trim();
      const shouldAutoUpdate =
        !currentBultos || currentBultos === '1 CJ' || /^\d+\s*CJS?$/i.test(currentBultos);
      const finalBultos =
        shouldAutoUpdate && parsed.bultos ? parsed.bultos : (currentBultos || '1 CJ');
      const finalWrBultos =
        finalBultos && finalBultos !== '1 CJ' ? `${normWrs} · ${finalBultos}` : normWrs;

      handleUpdateFila(index, 'wrCodes', normWrs);
      handleUpdateFila(index, 'bultos', finalBultos);
      handleUpdateFila(index, 'wrBultos', finalWrBultos);

      if (parsed.count > 1) {
        setFeedbackMsg(`${parsed.count} códigos WR quedaron guardados en esta parada.`);
        setTimeout(() => setFeedbackMsg(null), 4000);
      }
    } else {
      handleUpdateFila(index, 'wrCodes', text.trim());
    }
  };

  const handleGuardarRuta = async () => {
    setErrorMsg('');

    if (!choferNombre.trim()) {
      setErrorMsg('Selecciona un usuario registrado como chofer responsable.');
      return;
    }

    const paradasValidasPayload = paradas.filter(
      p => p.destinatario.trim() !== '' || (p.wrCodes && p.wrCodes.trim() !== '')
    );
    if (paradasValidasPayload.length === 0) {
      setErrorMsg('Debes ingresar al menos una parada con destinatario o código WR.');
      return;
    }

    const nombreRutaFinal = `Ruta ${fechaDespacho} - ${choferNombre.trim() || 'Chofer'}`;
    const normalizedParadas = paradasValidasPayload.map((p, idx) => {
      const wrCodes = (p.wrCodes || '').trim();
      const bultos = (p.bultos || '1 CJ').trim();
      const wrBultos = wrCodes
        ? (bultos && bultos !== '1 CJ' ? `${wrCodes} · ${bultos}` : wrCodes)
        : (bultos || p.wrBultos || '1 CJ');

      return {
        ...p,
        wrCodes,
        bultos,
        wrBultos,
        monedaCobro: p.monedaCobro || 'PEN',
        orden: idx + 1
      };
    });

    setIsSubmitting(true);
    try {
      saveChoferMemory(choferNombre, choferTelefono, vehiculoPlaca);

      if (isEditMode && editingRuta && onUpdateRuta) {
        await onUpdateRuta(
          editingRuta.id,
          {
            nombreRuta: nombreRutaFinal,
            choferNombre: choferNombre.trim(),
            choferTelefono: choferTelefono.trim() || undefined,
            vehiculoPlaca: (vehiculoPlaca.trim() || 'CFM-085').toUpperCase(),
            fechaDespacho,
            notas: notas.trim()
          },
          normalizedParadas
        );
      } else {
        await onSaveRuta(
          {
            nombreRuta: nombreRutaFinal,
            choferNombre: choferNombre.trim(),
            choferTelefono: choferTelefono.trim() || undefined,
            vehiculoPlaca: (vehiculoPlaca.trim() || 'CFM-085').toUpperCase(),
            fechaDespacho,
            notas: notas.trim()
          },
          normalizedParadas
        );
      }
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al guardar la ruta.';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const cobroTotals = calculateCobroTotalsByCurrency(paradas);
  const cobroSummaryText = formatCobroSummary(paradas);
  const paradasValidas = paradas.filter(
    p =>
      p.destinatario.trim() !== '' ||
      (p.wrCodes && p.wrCodes.trim() !== '') ||
      (p.direccion && p.direccion.trim() !== '')
  );

  const selectedReproCount = Object.values(selectedReprogramableIds).filter(Boolean).length;

  return (
    <div className="ruta-builder-overlay">
      <style>{`
        .ruta-builder-overlay {
          position: fixed;
          inset: 0;
          background-color: rgba(15, 23, 42, 0.78);
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 14px;
          box-sizing: border-box;
        }
        .ruta-builder-dialog {
          background: var(--amex-surface, #ffffff);
          color: var(--amex-ink, #0f172a);
          border: 1px solid var(--amex-border, transparent);
          border-radius: 16px;
          width: 100%;
          max-width: 1560px;
          max-height: 94vh;
          display: flex;
          flex-direction: column;
          box-shadow: var(--amex-shadow-overlay, 0 20px 25px -5px rgba(0, 0, 0, 0.15));
          overflow: hidden;
        }
        .ruta-builder-header {
          padding: 14px 22px;
          border-bottom: 1px solid var(--amex-border, #e2e8f0);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          background: var(--amex-surface-header, #f8fafc);
        }
        .ruta-builder-body {
          padding: 16px 22px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 14px;
          -webkit-overflow-scrolling: touch;
        }
        .ruta-builder-tabs-nav {
          display: none;
        }
        .ruta-builder-tab-btn {
          flex: 1;
          padding: 8px 12px;
          font-size: 12.5px;
          font-weight: 700;
          border: none;
          border-radius: 8px;
          background: transparent;
          color: var(--amex-ink-muted, #64748b);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .ruta-builder-tab-btn.active {
          background: var(--amex-surface, #ffffff);
          color: var(--amex-brand, #1d4ed8);
          box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
        .ruta-builder-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 20px;
          align-items: start;
          width: 100%;
        }
        .ruta-builder-layout.with-preview {
          grid-template-columns: minmax(0, 1.55fr) minmax(340px, 390px);
        }
        .ruta-builder-editor-col {
          display: flex;
          flex-direction: column;
          gap: 14px;
          min-width: 0;
        }
        .ruta-builder-preview-col {
          position: sticky;
          top: 0;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .ruta-builder-preview-col.desktop-collapsed {
          display: none;
        }
        .ruta-preview-card-sticky {
          background: var(--amex-surface-subtle, #f8fafc);
          border: 1px solid var(--amex-border, #e2e8f0);
          border-radius: 16px;
          padding: 12px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .ruta-phone-shell {
          background: #0f172a;
          border-radius: 28px;
          padding: 8px 8px 10px 8px;
        }
        .ruta-phone-notch {
          width: 72px;
          height: 10px;
          background: #020617;
          border-radius: 10px;
          margin: 2px auto 8px auto;
        }
        .ruta-phone-screen {
          background: var(--amex-canvas, #f1f5f9);
          border-radius: 20px;
          overflow-y: auto;
          max-height: calc(92vh - 240px);
          min-height: 440px;
          padding: 10px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .ruta-builder-meta-grid {
          background: var(--amex-surface-subtle, #f8fafc);
          border: 1px solid var(--amex-border, #e2e8f0);
          border-radius: 12px;
          padding: 14px 16px;
          display: grid;
          grid-template-columns: 1.4fr 1fr 0.8fr 0.9fr;
          gap: 12px;
        }
        .ruta-builder-toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }
        .ruta-builder-toolbar-actions {
          display: flex;
          gap: 7px;
          flex-wrap: wrap;
        }
        .ruta-builder-footer {
          padding: 14px 22px;
          border-top: 1px solid var(--amex-border, #e2e8f0);
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: var(--amex-surface-header, #f8fafc);
          flex-wrap: wrap;
          gap: 12px;
        }
        .ruta-builder-footer-summary {
          display: flex;
          gap: 16px;
          font-size: 13px;
        }
        .ruta-builder-footer-btns {
          display: flex;
          gap: 10px;
        }
        .ruta-preview-toggle-desktop {
          display: inline-flex;
        }

        @media (max-width: 1180px) {
          .ruta-preview-toggle-desktop {
            display: none !important;
          }
          .ruta-builder-tabs-nav {
            display: flex;
            gap: 8px;
            background: var(--amex-surface-subtle, #f1f5f9);
            padding: 4px;
            border-radius: 10px;
            border: 1px solid var(--amex-border, #e2e8f0);
          }
          .ruta-builder-layout,
          .ruta-builder-layout.with-preview {
            display: block;
          }
          .ruta-builder-preview-col.desktop-collapsed {
            display: flex;
          }
          .ruta-builder-editor-col.mobile-hidden,
          .ruta-builder-preview-col.mobile-hidden {
            display: none !important;
          }
          .ruta-builder-meta-grid {
            grid-template-columns: 1fr 1fr;
          }
          .ruta-phone-screen {
            max-height: 55vh !important;
            min-height: 360px !important;
          }
        }

        @media (max-width: 768px) {
          .ruta-builder-meta-grid {
            grid-template-columns: 1fr !important;
          }
          .ruta-builder-toolbar-actions {
            display: grid !important;
            grid-template-columns: 1fr 1fr !important;
            width: 100% !important;
          }
          .ruta-builder-footer {
            flex-direction: column !important;
            align-items: stretch !important;
          }
          .ruta-builder-footer-btns {
            display: grid !important;
            grid-template-columns: 1fr 2fr !important;
            width: 100% !important;
          }
        }
      `}</style>

      <div className="ruta-builder-dialog">
        {/* Cabecera */}
        <div className="ruta-builder-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '17.5px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
              {isEditMode ? `Editar Ruta (${editingRuta?.codigoRuta})` : 'Armar Hoja de Ruta y Despacho Diario'}
            </h2>
            <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
              {isEditMode
                ? 'Agrega, quita o reordena paradas sin perder fotos, estados ni cobros ya registrados.'
                : 'Ingresa o pega paradas, sugiere clientes conocidos y agrupa por distrito sin depender del inventario.'}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="ruta-preview-toggle-desktop"
              onClick={() => setShowPreviewPane(prev => !prev)}
              style={{
                background: showPreviewPane ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-surface, #ffffff)',
                border: showPreviewPane
                  ? '1px solid #2563eb'
                  : '1px solid var(--amex-border-strong, #cbd5e1)',
                color: showPreviewPane ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink-secondary, #334155)',
                borderRadius: '8px',
                padding: '7px 12px',
                fontSize: '12px',
                fontWeight: 700,
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Smartphone className="w-4 h-4" />
              {showPreviewPane ? 'Ocultar Vista Móvil' : 'Vista Previa Chofer'}
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--amex-ink-muted, #64748b)',
                cursor: 'pointer',
                padding: '6px'
              }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Cuerpo */}
        <div className="ruta-builder-body">
          {/* Tabs móviles */}
          <div className="ruta-builder-tabs-nav">
            <button
              type="button"
              className={`ruta-builder-tab-btn ${activeTabBuilder === 'editor' ? 'active' : ''}`}
              onClick={() => setActiveTabBuilder('editor')}
            >
              <Clipboard className="w-4 h-4" /> Editor ({paradas.length})
            </button>
            <button
              type="button"
              className={`ruta-builder-tab-btn ${activeTabBuilder === 'preview' ? 'active' : ''}`}
              onClick={() => setActiveTabBuilder('preview')}
            >
              <Smartphone className="w-4 h-4" /> Vista Chofer ({paradasValidas.length})
            </button>
          </div>

          <div className={`ruta-builder-layout ${showPreviewPane ? 'with-preview' : ''}`}>
            {/* Columna Editor */}
            <div className={`ruta-builder-editor-col ${activeTabBuilder !== 'editor' ? 'mobile-hidden' : ''}`}>
              {errorMsg && (
                <div
                  style={{
                    background: 'var(--amex-danger-bg, #fef2f2)',
                    border: '1px solid var(--amex-danger-border, #fecaca)',
                    color: 'var(--amex-danger, #dc2626)',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontWeight: 600
                  }}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                </div>
              )}

              {/* Datos de Cabecera: Chofer, Celular, Placa, Fecha, Notas */}
              <div className="ruta-builder-meta-grid">
                <div>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    <span>Chofer / Responsable *</span>
                    {isLoadingUsuarios && <span style={{ fontSize: '10.5px', color: '#2563eb' }}>Cargando...</span>}
                  </label>
                  <select
                    value={selectedUserId || (isCustomChofer ? '__custom__' : (choferNombre ? '__custom__' : ''))}
                    onChange={handleChoferSelectChange}
                    disabled={isLoadingUsuarios}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '13px',
                      fontWeight: 700,
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)'
                    }}
                  >
                    <option value="" disabled>
                      {isLoadingUsuarios ? 'Cargando usuarios...' : '-- Seleccionar Chofer --'}
                    </option>
                    {usuariosSistema.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.nombre_completo} {u.rol_nombre ? `(${u.rol_nombre})` : ''}
                      </option>
                    ))}
                    <option value="__custom__">Otro / Escribir manual...</option>
                  </select>

                  {isCustomChofer && (
                    <input
                      type="text"
                      placeholder="Nombre del chofer..."
                      value={choferNombre}
                      onChange={e => setChoferNombre(e.target.value)}
                      onBlur={() => applyChoferMemoryIfAvailable(choferNombre)}
                      style={{
                        width: '100%',
                        marginTop: '6px',
                        padding: '7px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--amex-brand-border, #93c5fd)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        background: 'var(--amex-brand-subtle, #eff6ff)'
                      }}
                    />
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    Celular Chofer (WhatsApp)
                  </label>
                  <input
                    type="text"
                    placeholder="999 888 777"
                    value={choferTelefono}
                    onChange={e => setChoferTelefono(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontFamily: 'monospace',
                      fontSize: '13px'
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    Placa Vehículo
                  </label>
                  <input
                    type="text"
                    placeholder="CFM-085"
                    value={vehiculoPlaca}
                    onChange={e => setVehiculoPlaca(e.target.value.toUpperCase())}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      fontSize: '13px'
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    Fecha de Despacho
                  </label>
                  <input
                    type="date"
                    value={fechaDespacho}
                    onChange={e => setFechaDespacho(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontSize: '13px'
                    }}
                  />
                </div>

                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    Observaciones / Instrucciones de Ruta
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Cobrar en efectivo al llegar, priorizar entregas de la mañana"
                    value={notas}
                    onChange={e => setNotas(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontSize: '13px'
                    }}
                  />
                </div>
              </div>

              {/* Barra de Herramientas de Paradas */}
              <div className="ruta-builder-toolbar">
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  Paradas de Entrega ({paradas.filter(p => p.destinatario.trim()).length} clientes)
                </div>

                <div className="ruta-builder-toolbar-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAmexitoAi(prev => !prev);
                      if (!showAmexitoAi) {
                        setShowPasteArea(false);
                        setShowReprogramados(false);
                      }
                    }}
                    onPaste={handleQuickPasteOnAiButton}
                    style={{
                      background: 'linear-gradient(135deg, #7c3aed, #2563eb)',
                      border: '1px solid rgba(124, 58, 237, 0.5)',
                      color: '#ffffff',
                      borderRadius: '8px',
                      padding: '7px 12px',
                      fontSize: '12px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AMEXito IA</span>
                    {aiImages.length > 0 && (
                      <span style={{ background: 'rgba(255,255,255,0.22)', padding: '0 6px', borderRadius: '999px', fontSize: '10px' }}>
                        {aiImages.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteArea(!showPasteArea);
                      if (!showPasteArea) {
                        setShowAmexitoAi(false);
                        setShowReprogramados(false);
                      }
                    }}
                    style={{
                      background: showPasteArea ? 'var(--amex-surface-hover, #e2e8f0)' : 'var(--amex-brand-subtle, #eff6ff)',
                      border: '1px solid var(--amex-brand-border, #bfdbfe)',
                      color: 'var(--amex-brand, #1d4ed8)',
                      borderRadius: '8px',
                      padding: '7px 11px',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer'
                    }}
                  >
                    <Clipboard className="w-3.5 h-3.5" /> Pegar Excel / WRs
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleReprogramados}
                    style={{
                      background: showReprogramados ? 'var(--amex-amber-bg, #fef3c7)' : 'var(--amex-canvas, #f8fafc)',
                      border: '1px solid var(--amex-amber-border, #fde68a)',
                      color: 'var(--amex-amber, #b45309)',
                      borderRadius: '8px',
                      padding: '7px 11px',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer'
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Jalar Reprogramados
                  </button>

                  <button
                    type="button"
                    onClick={handleAgruparPorDistrito}
                    disabled={paradas.length < 2}
                    style={{
                      background: 'var(--amex-canvas, #f8fafc)',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      color: 'var(--amex-ink-secondary, #334155)',
                      borderRadius: '8px',
                      padding: '7px 11px',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: paradas.length < 2 ? 'not-allowed' : 'pointer',
                      opacity: paradas.length < 2 ? 0.5 : 1
                    }}
                    title="Ordena las paradas agrupándolas por zona y distrito"
                  >
                    <MapPin className="w-3.5 h-3.5 text-blue-600" /> Agrupar por Distrito
                  </button>

                  <button
                    type="button"
                    onClick={handleAddFila}
                    style={{
                      background: 'var(--amex-canvas, #f8fafc)',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      color: 'var(--amex-ink-secondary, #334155)',
                      borderRadius: '8px',
                      padding: '7px 11px',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer'
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar Fila
                  </button>
                </div>
              </div>

              {feedbackMsg && (
                <div
                  style={{
                    background: 'var(--amex-ok-bg, #ecfdf5)',
                    border: '1px solid var(--amex-ok-border, #a7f3d0)',
                    color: 'var(--amex-ok, #065f46)',
                    borderRadius: '8px',
                    padding: '8px 14px',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{feedbackMsg}</span>
                  </div>
                  {lastAiSnapshot && (
                    <button
                      type="button"
                      onClick={handleUndoLastSnapshot}
                      style={{
                        background: 'var(--amex-surface, #ffffff)',
                        border: '1px solid var(--amex-ok-border, #6ee7b7)',
                        color: 'var(--amex-ok, #065f46)',
                        borderRadius: '6px',
                        padding: '4px 10px',
                        fontSize: '11px',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      <Undo2 className="w-3.5 h-3.5" /> Deshacer
                    </button>
                  )}
                </div>
              )}

              {/* Panel Reprogramados */}
              {showReprogramados && (
                <div
                  style={{
                    background: 'var(--amex-amber-bg, #fffbeb)',
                    border: '1px solid var(--amex-amber-border, #fde68a)',
                    borderRadius: '12px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--amex-amber, #92400e)' }}>
                      Paradas No Entregadas / Reprogramadas recientes
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {selectedReproCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleImportReprogramables(
                              reprogramables.filter(item => selectedReprogramableIds[item.id])
                            )
                          }
                          style={{
                            background: '#d97706',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '7px',
                            padding: '5px 12px',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          Jalar seleccionadas ({selectedReproCount})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowReprogramados(false)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--amex-ink-muted, #64748b)', fontSize: '12px', cursor: 'pointer' }}
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>

                  {isLoadingReprogramables ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
                      <Loader2 className="w-4 h-4 animate-spin" /> Buscando incidencias recientes...
                    </div>
                  ) : reprogramables.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
                      No hay paradas marcadas como No Entregadas o Reprogramadas.
                    </div>
                  ) : (
                    <div style={{ maxHeight: '210px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {reprogramables.map(item => (
                        <div
                          key={item.id}
                          style={{
                            background: 'var(--amex-surface, #ffffff)',
                            border: '1px solid var(--amex-border, #e2e8f0)',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            fontSize: '12px'
                          }}
                        >
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, cursor: 'pointer', minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={Boolean(selectedReprogramableIds[item.id])}
                              onChange={e =>
                                setSelectedReprogramableIds(prev => ({
                                  ...prev,
                                  [item.id]: e.target.checked
                                }))
                              }
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                                {item.destinatario}{' '}
                                <span style={{ fontWeight: 600, fontSize: '11px', color: '#dc2626' }}>
                                  ({item.motivoNoEntrega || item.estado})
                                </span>
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>
                                {item.wrBultos} · {item.direccion} ({item.distrito}) · {item.codigoRuta}
                              </div>
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleImportReprogramables([item])}
                            style={{
                              background: 'var(--amex-brand-subtle, #eff6ff)',
                              border: '1px solid var(--amex-brand-border, #bfdbfe)',
                              color: 'var(--amex-brand, #1d4ed8)',
                              borderRadius: '6px',
                              padding: '4px 9px',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              flexShrink: 0
                            }}
                          >
                            + Jalar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Panel AMEXito IA */}
              <AmexitoAiRutaPanel
                isOpen={showAmexitoAi}
                onClose={() => setShowAmexitoAi(false)}
                aiText={aiText}
                onAiTextChange={setAiText}
                aiImages={aiImages}
                onAddImages={items => setAiImages(prev => [...prev, ...items])}
                onRemoveImage={id => setAiImages(prev => prev.filter(img => img.id !== id))}
                onClearAll={() => {
                  setAiText('');
                  setAiImages([]);
                  setAiErrorMsg('');
                }}
                onProcess={handleProcessAmexitoAi}
                isProcessing={isAiProcessing}
                errorMsg={aiErrorMsg}
                onError={setAiErrorMsg}
              />

              {/* Panel Pegado Rápido */}
              {showPasteArea && (
                <div
                  style={{
                    background: 'var(--amex-ok-bg, #f0fdf4)',
                    border: '1px dashed var(--amex-ok-border, #86efac)',
                    borderRadius: '12px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ok, #166534)' }}>
                      Pegar Filas o Columna de Códigos WR desde Excel:
                    </div>
                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      style={{
                        background: 'var(--amex-surface, #ffffff)',
                        border: '1px solid var(--amex-ok-border, #86efac)',
                        color: 'var(--amex-ok, #15803d)',
                        borderRadius: '6px',
                        padding: '4px 10px',
                        fontSize: '11px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        cursor: 'pointer'
                      }}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" /> Pegar Portapapeles
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={pasteText}
                    onChange={e => setPasteText(e.target.value)}
                    placeholder={'Columna de WRs:\nWR000485000\n405148 - 405149\n\nO filas de Excel:\nDANIEL VALDIVIA\t405148\tCALLE FRANCIA 510\tMIRAFLORES\t997 370 290'}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontFamily: 'monospace',
                      fontSize: '11.5px'
                    }}
                  />
                  {pasteError && (
                    <div style={{ fontSize: '11.5px', color: 'var(--amex-danger, #dc2626)', fontWeight: 600 }}>
                      {pasteError}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      onClick={() => setShowPasteArea(false)}
                      style={{ background: 'transparent', border: 'none', color: 'var(--amex-ink-muted, #64748b)', fontSize: '12px', cursor: 'pointer' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleProcessQuickPaste}
                      style={{ background: '#16a34a', color: '#ffffff', border: 'none', borderRadius: '6px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      Procesar y Cargar a la Tabla
                    </button>
                  </div>
                </div>
              )}

              {/* Tabla Editable a Ancho Completo */}
              <div style={{ border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '10px', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', minWidth: '980px' }}>
                  <thead>
                    <tr style={{ background: 'var(--amex-canvas, #f8fafc)', borderBottom: '1px solid var(--amex-border, #e2e8f0)', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 800 }}>
                      <th style={{ padding: '8px 6px', width: '66px', textAlign: 'center' }}>Orden</th>
                      <th style={{ padding: '8px 8px', minWidth: '170px' }}>Destinatario *</th>
                      <th style={{ padding: '8px 8px', minWidth: '175px' }}>Códigos WR *</th>
                      <th style={{ padding: '8px 8px', width: '92px' }}>Bultos</th>
                      <th style={{ padding: '8px 8px', minWidth: '190px' }}>Dirección Completa *</th>
                      <th style={{ padding: '8px 8px', width: '165px' }}>Distrito (Zona)</th>
                      <th style={{ padding: '8px 8px', width: '120px' }}>Teléfono</th>
                      <th style={{ padding: '8px 8px', width: '138px' }}>Cobrar (S/ | $)</th>
                      <th style={{ padding: '8px 6px', width: '36px' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {paradas.map((parada, idx) => {
                      const wrValue = parada.wrCodes !== undefined ? parada.wrCodes : (parada.wrBultos || '');
                      const parsedInfo = parseWrAndBultos(wrValue);
                      const suggestions =
                        activeAutocompleteRow === idx
                          ? buscarSugerenciasParadas(parada.destinatario, {
                              clientes,
                              paquetes,
                              paradasRecientes: historialParadas
                            })
                          : [];

                      return (
                        <tr
                          key={parada.id || `row-${idx}`}
                          draggable
                          onDragStart={() => setDraggedIdx(idx)}
                          onDragOver={e => e.preventDefault()}
                          onDrop={() => handleDropRow(idx)}
                          style={{
                            borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                            background: draggedIdx === idx ? 'var(--amex-brand-subtle, #eff6ff)' : 'transparent'
                          }}
                        >
                          {/* Orden + Drag + Up/Down */}
                          <td style={{ padding: '6px 4px', textAlign: 'center', verticalAlign: 'top' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px' }}>
                              <span
                                style={{ cursor: 'grab', color: 'var(--amex-ink-faint, #94a3b8)', display: 'inline-flex' }}
                                title="Arrastrar para reordenar"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </span>
                              <span style={{ fontWeight: 800, color: 'var(--amex-ink-muted, #64748b)', minWidth: '16px' }}>
                                {idx + 1}
                              </span>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveFila(idx, 'up')}
                                  style={{ background: 'transparent', border: 'none', padding: 0, cursor: idx === 0 ? 'not-allowed' : 'pointer', opacity: idx === 0 ? 0.25 : 0.7 }}
                                  title="Subir"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === paradas.length - 1}
                                  onClick={() => handleMoveFila(idx, 'down')}
                                  style={{ background: 'transparent', border: 'none', padding: 0, cursor: idx === paradas.length - 1 ? 'not-allowed' : 'pointer', opacity: idx === paradas.length - 1 ? 0.25 : 0.7 }}
                                  title="Bajar"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </td>

                          {/* Destinatario con Autocompletado */}
                          <td style={{ padding: '6px 6px', position: 'relative', verticalAlign: 'top' }}>
                            <input
                              type="text"
                              placeholder="Ej: Daniel Valdivia"
                              value={parada.destinatario}
                              onFocus={() => setActiveAutocompleteRow(idx)}
                              onBlur={() => setTimeout(() => setActiveAutocompleteRow(cur => (cur === idx ? null : cur)), 180)}
                              onChange={e => {
                                handleUpdateFila(idx, 'destinatario', e.target.value);
                                setActiveAutocompleteRow(idx);
                              }}
                              style={{
                                width: '100%',
                                padding: '6px 8px',
                                borderRadius: '4px',
                                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                fontWeight: 700
                              }}
                            />
                            {activeAutocompleteRow === idx && suggestions.length > 0 && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '38px',
                                  left: '6px',
                                  right: '-80px',
                                  zIndex: 50,
                                  background: 'var(--amex-surface, #ffffff)',
                                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                  borderRadius: '8px',
                                  boxShadow: '0 10px 24px rgba(15, 23, 42, 0.16)',
                                  maxHeight: '210px',
                                  overflowY: 'auto'
                                }}
                              >
                                {suggestions.map(sug => (
                                  <button
                                    key={sug.id}
                                    type="button"
                                    onMouseDown={e => {
                                      e.preventDefault();
                                      handleApplySuggestion(idx, sug);
                                    }}
                                    style={{
                                      width: '100%',
                                      textAlign: 'left',
                                      padding: '7px 10px',
                                      background: 'transparent',
                                      border: 'none',
                                      borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px'
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                      <span style={{ fontWeight: 800, fontSize: '12px', color: 'var(--amex-ink, #0f172a)' }}>
                                        {sug.destinatario}
                                      </span>
                                      <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#2563eb' }}>
                                        {sug.fuente === 'cliente' ? 'Cliente' : sug.fuente === 'ruta_previa' ? 'Ruta previa' : 'Paquete'}
                                      </span>
                                    </div>
                                    <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>
                                      {sug.direccion || 'Sin dirección'} · {sug.distrito} {sug.telefono ? `· ${sug.telefono}` : ''}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>

                          {/* WRs */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                              <input
                                type="text"
                                placeholder="405148-405149 ó /"
                                value={wrValue}
                                onChange={e => handleWrChange(idx, e.target.value)}
                                onBlur={() => handleWrBlur(idx)}
                                onPaste={e => handleWrCellPaste(idx, e)}
                                style={{
                                  width: '100%',
                                  padding: '6px 8px',
                                  borderRadius: '4px',
                                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                  fontFamily: 'monospace',
                                  fontWeight: 600,
                                  fontSize: '12px'
                                }}
                              />
                              {parsedInfo.count > 0 && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    color: parsedInfo.count > 1 ? 'var(--amex-ok, #15803d)' : 'var(--amex-brand, #2563eb)',
                                    fontWeight: 800
                                  }}
                                >
                                  {parsedInfo.count} {parsedInfo.count === 1 ? 'WR detectado' : 'WRs detectados'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Bultos */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <input
                              type="text"
                              placeholder="1 CJ"
                              value={parada.bultos !== undefined ? parada.bultos : '1 CJ'}
                              onChange={e => handleUpdateFila(idx, 'bultos', e.target.value)}
                              style={{
                                width: '100%',
                                padding: '6px 6px',
                                borderRadius: '4px',
                                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                fontSize: '12px',
                                fontWeight: 700,
                                textAlign: 'center'
                              }}
                            />
                          </td>

                          {/* Dirección */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <input
                              type="text"
                              placeholder="Calle, número, dpto, ref..."
                              value={parada.direccion}
                              onChange={e => handleUpdateFila(idx, 'direccion', e.target.value)}
                              style={{
                                width: '100%',
                                padding: '6px 8px',
                                borderRadius: '4px',
                                border: '1px solid var(--amex-border-strong, #cbd5e1)'
                              }}
                            />
                          </td>

                          {/* Distrito */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <DistrictSearchSelect
                              value={parada.distrito}
                              onChange={val => handleUpdateFila(idx, 'distrito', val)}
                            />
                          </td>

                          {/* Teléfono */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <input
                              type="text"
                              placeholder="997 370 290"
                              value={parada.telefono}
                              onChange={e => handleUpdateFila(idx, 'telefono', e.target.value)}
                              style={{
                                width: '100%',
                                padding: '6px 8px',
                                borderRadius: '4px',
                                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                fontFamily: 'monospace'
                              }}
                            />
                          </td>

                          {/* Cobrar (S/ por defecto) */}
                          <td style={{ padding: '6px 6px', verticalAlign: 'top' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <select
                                value={parada.monedaCobro || 'PEN'}
                                onChange={e => handleUpdateFila(idx, 'monedaCobro', e.target.value as MonedaCobro)}
                                aria-label={`Moneda parada ${idx + 1}`}
                                style={{
                                  padding: '6px 3px',
                                  borderRadius: '4px',
                                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                  background: 'var(--amex-surface, #ffffff)',
                                  color: 'var(--amex-ink, #0f172a)',
                                  fontSize: '11.5px',
                                  fontWeight: 800
                                }}
                              >
                                <option value="PEN">S/</option>
                                <option value="USD">$</option>
                              </select>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                value={parada.montoCobro || ''}
                                onChange={e => handleUpdateFila(idx, 'montoCobro', parseFloat(e.target.value) || 0)}
                                style={{
                                  width: '100%',
                                  minWidth: '62px',
                                  padding: '6px 6px',
                                  borderRadius: '4px',
                                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                  textAlign: 'right'
                                }}
                              />
                            </div>
                          </td>

                          {/* Eliminar fila */}
                          <td style={{ padding: '6px 4px', textAlign: 'center', verticalAlign: 'top' }}>
                            {paradas.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveFila(idx)}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: '#ef4444',
                                  cursor: 'pointer',
                                  padding: '4px'
                                }}
                                title="Eliminar fila"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={handleAddFila}
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                  color: 'var(--amex-brand, #2563eb)',
                  borderRadius: '8px',
                  padding: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                <Plus className="w-4 h-4" /> Agregar otra parada
              </button>
            </div>

            {/* Columna Preview Móvil (Plegable en PC, Tab en Móvil) */}
            <div
              className={`ruta-builder-preview-col ${!showPreviewPane ? 'desktop-collapsed' : ''} ${activeTabBuilder !== 'preview' ? 'mobile-hidden' : ''}`}
            >
              <div className="ruta-preview-card-sticky">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <Smartphone className="w-4 h-4 text-blue-600" />
                    <span style={{ fontSize: '13px', fontWeight: 800 }}>Vista Previa Chofer</span>
                  </div>
                  <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '2px 7px', borderRadius: '999px' }}>
                    En Vivo
                  </span>
                </div>

                <div className="ruta-phone-shell">
                  <div className="ruta-phone-notch" />
                  <div className="ruta-phone-screen">
                    <div
                      style={{
                        background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
                        borderRadius: '12px',
                        padding: '12px',
                        color: '#ffffff'
                      }}
                    >
                      <div style={{ fontSize: '10px', opacity: 0.85, fontWeight: 700 }}>HOJA DE REPARTO</div>
                      <div style={{ fontSize: '14px', fontWeight: 900, marginTop: '2px' }}>
                        {choferNombre.trim() || 'Chofer por Asignar'}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.2)', fontSize: '11px' }}>
                        <div>
                          <span style={{ opacity: 0.75, fontSize: '9.5px', display: 'block' }}>PLACA</span>
                          <strong>{vehiculoPlaca.trim() || 'CFM-085'}</strong>
                        </div>
                        <div>
                          <span style={{ opacity: 0.75, fontSize: '9.5px', display: 'block' }}>COBRO TOTAL</span>
                          <strong style={{ color: cobroTotals.hasAny ? '#fde047' : '#ffffff' }}>
                            {cobroTotals.hasAny ? cobroSummaryText : 'S/ 0.00'}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {paradasValidas.length === 0 ? (
                      <div style={{ background: '#ffffff', border: '2px dashed #cbd5e1', borderRadius: '10px', padding: '24px 12px', textAlign: 'center', color: '#64748b' }}>
                        <Eye className="w-7 h-7 mx-auto mb-1 text-slate-300" />
                        <div style={{ fontSize: '12px', fontWeight: 700 }}>Sin paradas agregadas</div>
                      </div>
                    ) : (
                      paradasValidas.map((parada, idx) => (
                        <div
                          key={idx}
                          style={{
                            background: '#ffffff',
                            border: '1px solid #e2e8f0',
                            borderRadius: '10px',
                            padding: '9px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ background: '#2563eb', color: '#fff', fontSize: '10px', fontWeight: 900, padding: '2px 5px', borderRadius: '4px' }}>
                              #{idx + 1}
                            </span>
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', flex: 1 }}>
                              {parada.destinatario.trim() || 'Cliente Pendiente'}
                            </span>
                          </div>
                          <div style={{ fontSize: '10.5px', color: '#475569' }}>
                            <MapPin className="w-3 h-3 inline mr-1" />
                            {parada.direccion.trim() || 'Dirección por definir'} ({parada.distrito})
                          </div>
                          {Number(parada.montoCobro) > 0 && (
                            <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#b45309' }}>
                              Cobrar: {(parada.monedaCobro || 'PEN') === 'PEN' ? 'S/' : '$'} {Number(parada.montoCobro).toFixed(2)}
                            </div>
                          )}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px', marginTop: '2px' }}>
                            <span style={{ background: '#22c55e', color: '#fff', fontSize: '9.5px', fontWeight: 700, borderRadius: '4px', padding: '3px', textAlign: 'center' }}>
                              <MessageCircle className="w-2.5 h-2.5 inline mr-0.5" /> WA
                            </span>
                            <span style={{ background: '#3b82f6', color: '#fff', fontSize: '9.5px', fontWeight: 700, borderRadius: '4px', padding: '3px', textAlign: 'center' }}>
                              <Phone className="w-2.5 h-2.5 inline mr-0.5" /> Llamar
                            </span>
                            <span style={{ background: '#64748b', color: '#fff', fontSize: '9.5px', fontWeight: 700, borderRadius: '4px', padding: '3px', textAlign: 'center' }}>
                              <MapPin className="w-2.5 h-2.5 inline mr-0.5" /> Mapa
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="ruta-builder-footer">
          <div className="ruta-builder-footer-summary">
            <span>
              Total Paradas: <strong>{paradasValidas.length}</strong>
            </span>
            {cobroTotals.hasAny && (
              <span>
                Total a Cobrar:{' '}
                <strong style={{ color: 'var(--amex-amber, #b45309)' }}>{cobroSummaryText}</strong>
              </span>
            )}
          </div>

          <div className="ruta-builder-footer-btns">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                color: 'var(--amex-ink-secondary, #475569)',
                borderRadius: '8px',
                padding: '9px 16px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={handleGuardarRuta}
              disabled={isSubmitting}
              style={{
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                padding: '9px 22px',
                fontSize: '13px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                opacity: isSubmitting ? 0.7 : 1
              }}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSubmitting
                ? 'Guardando...'
                : isEditMode
                  ? 'Guardar Cambios en Ruta'
                  : 'Guardar y Publicar Ruta'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
