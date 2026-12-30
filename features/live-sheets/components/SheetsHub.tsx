'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { HojaCotejo, TipoProcesoCotejo } from '@/types';
import {
  Search,
  Plus,
  MoreVertical,
  FileSpreadsheet,
  Users,
  Copy,
  Check,
  FolderOpen,
  ArrowUpDown,
  LayoutGrid,
  List,
  Trash2,
  Edit2,
  ExternalLink,
  Sparkles,
  ChevronDown,
  X,
  RotateCcw,
  ArrowLeft,
  ShieldCheck,
  Lock
} from 'lucide-react';
import { getSheetLongCode } from '../utils/codeFormatters';
import {
  SHEET_TEMPLATE_META,
  SHEET_TYPE_FILTER_ORDER,
  countSheetsByTemplateMode,
  filterSheetsByTemplateMode,
  getDefaultProcessTypeForMode,
  resolveSheetMeta,
  type SheetTypeFilter
} from '../utils/sheetTemplateMeta';
import {
  formatSheetDateTime,
  groupSheetsByDateBucket,
  type SheetDateField,
} from '../utils/sheetDateGroups';
import { SheetTemplateMode } from '../types';
import { confirmDialog, promptDialog } from '@/lib/dialog';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { useModuleBackgroundSync } from '@/lib/sync/useModuleBackgroundSync';
import './sheets-hub.css';

interface SheetsHubProps {
  hojas: HojaCotejo[];
  allActiveHojas?: HojaCotejo[];
  trashedHojas?: HojaCotejo[];
  isLoading: boolean;
  isLoadingTrash?: boolean;
  currentUser?: { nombre: string; rol: string } | null;
  onOpenSheet: (sheetId: string) => void;
  onCreateSheet: (
    title: string,
    tipoProceso?: TipoProcesoCotejo,
    templateMode?: SheetTemplateMode
  ) => Promise<void>;
  onRenameSheet: (sheetId: string, newTitle: string) => Promise<void>;
  onDeleteSheet: (sheetId: string) => Promise<void>;
  onRestoreSheet?: (sheetId: string) => Promise<void>;
  onPermanentDeleteSheet?: (sheetId: string) => Promise<void>;
  onDuplicateSheet: (sheetId: string) => Promise<void>;
}

export { getSheetLongCode } from '../utils/codeFormatters';

export default function SheetsHub({
  hojas = [],
  allActiveHojas = [],
  trashedHojas = [],
  isLoading = false,
  isLoadingTrash = false,
  currentUser,
  onOpenSheet,
  onCreateSheet,
  onRenameSheet,
  onDeleteSheet,
  onRestoreSheet,
  onPermanentDeleteSheet,
  onDuplicateSheet
}: SheetsHubProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'me'>('all');
  const [typeFilter, setTypeFilter] = useState<SheetTypeFilter>('ALL');
  const [sortOrder, setSortOrder] = useState<'modified' | 'created' | 'title'>('modified');
  const [showTrash, setShowTrash] = useState(false);
  const [showTemplates, setShowTemplates] = useState(true);
  const [busySheetId, setBusySheetId] = useState<string | null>(null);
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);
  const hubContainerRef = useRef<HTMLDivElement>(null);
  useModuleBackgroundSync(isLoading && hojas.length > 0);

  // Menú contextual de opciones para un libro específico (position: fixed en viewport)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  // Estado de copiado
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; undoSheetId?: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cerrar menú contextual al hacer clic fuera, hacer scroll o presionar Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-hub-menu-trigger="true"]')) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpenId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null);
    };
    const handleScroll = () => setMenuOpenId(null);
    const container = hubContainerRef.current;

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScroll);
    container?.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScroll);
      container?.removeEventListener('scroll', handleScroll);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (message: string, undoSheetId?: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, undoSheetId });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, undoSheetId ? 6500 : 2600);
  };

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Continuar al fallback clásico (iOS/Android en HTTP LAN o permisos restringidos)
    }

    try {
      if (typeof document === 'undefined') return false;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      return copied;
    } catch {
      return false;
    }
  };

  const handleCopyLongCode = async (e: React.MouseEvent, sheet: HojaCotejo) => {
    e.stopPropagation();
    const code = getSheetLongCode(sheet.id);
    const copied = await copyTextSafely(code);
    if (copied) {
      setCopiedCodeId(sheet.id);
      showToast(`Código largo copiado: ${code}`);
      setTimeout(() => setCopiedCodeId(null), 2000);
    } else {
      showToast(`Código: ${code}`);
    }
  };

  const handleCopyLink = async (e: React.MouseEvent, sheet: HojaCotejo) => {
    e.stopPropagation();
    const code = getSheetLongCode(sheet.id);
    const fullUrl = `${window.location.origin}/amex-excel/d/${code}`;
    const copied = await copyTextSafely(fullUrl);
    showToast(
      copied
        ? 'Enlace directo copiado al portapapeles'
        : 'No se pudo copiar automáticamente (usa HTTPS para portapapeles directo)'
    );
    setMenuOpenId(null);
  };

  const handleOpenContextMenu = (e: React.MouseEvent, sheetId: string) => {
    e.stopPropagation();
    if (menuOpenId === sheetId) {
      setMenuOpenId(null);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const menuWidth = 230;
    const estimatedMenuHeight = 256;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estimatedMenuHeight + 12 && rect.top > estimatedMenuHeight
        ? Math.max(12, rect.top - estimatedMenuHeight - 4)
        : Math.min(rect.bottom + 4, window.innerHeight - estimatedMenuHeight - 12);
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));

    setMenuPosition({ top, left });
    setMenuOpenId(sheetId);
  };

  const renderFixedTypeBadge = (mode: SheetTemplateMode, compact = false) => {
    const meta = SHEET_TEMPLATE_META[mode];
    return (
      <span
        className="gsheet-hub-type-badge"
        title={`Tipo de archivo fijo (no modificable): ${meta.label}`}
        style={{
          background: meta.badgeBg,
          borderColor: meta.badgeBorder,
          color: meta.badgeColor,
        }}
      >
        <Lock size={10} aria-hidden="true" />
        <span>{compact ? meta.shortLabel : meta.label}</span>
      </span>
    );
  };

  const handleSafeCreateSheet = async (
    defaultTitle: string,
    tipoProceso?: TipoProcesoCotejo,
    templateMode?: SheetTemplateMode
  ) => {
    if (isCreatingSheet) return;
    const resolvedMode: SheetTemplateMode = templateMode || 'COTEJO';
    const resolvedProcess = tipoProceso || getDefaultProcessTypeForMode(resolvedMode);
    const meta = SHEET_TEMPLATE_META[resolvedMode];

    const customTitle = await promptDialog({
      title: `Crear ${meta.label}`,
      message: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 600 }}>
              Tipo fijo (no modificable):
            </span>
            {renderFixedTypeBadge(resolvedMode)}
          </div>
          <span>Escribe el nombre que tendrá este libro en AMEX Excel:</span>
        </div>
      ),
      defaultValue: defaultTitle || meta.defaultTitle,
      placeholder: `Ej. ${meta.shortLabel} - 26/12`,
      confirmText: 'Crear libro'
    });

    if (customTitle === null) return;
    const finalTitle = customTitle.trim() || defaultTitle || meta.defaultTitle;

    setIsCreatingSheet(true);
    try {
      await onCreateSheet(finalTitle, resolvedProcess, resolvedMode);
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const handleRename = async (sheet: HojaCotejo, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setMenuOpenId(null);
    const meta = resolveSheetMeta(sheet as HojaCotejo & { templateMode?: SheetTemplateMode });
    const newTitle = await promptDialog({
      title: 'Renombrar libro',
      message: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 600 }}>
              Tipo fijo (no se puede cambiar):
            </span>
            {renderFixedTypeBadge(meta.mode)}
          </div>
          <span>Ingresa el nuevo nombre para este archivo:</span>
        </div>
      ),
      defaultValue: sheet.titulo,
      placeholder: 'Nombre del archivo...',
      confirmText: 'Guardar nombre'
    });
    if (newTitle && newTitle.trim() && newTitle.trim() !== sheet.titulo) {
      await onRenameSheet(sheet.id, newTitle.trim());
      showToast(`Renombrado a "${newTitle.trim()}"`);
    }
  };

  const handleDelete = async (sheet: HojaCotejo, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setMenuOpenId(null);
    if (busySheetId === sheet.id) return;
    const confirmed = await confirmDialog({
      title: 'Mover libro a la papelera',
      message: `¿Mover el libro "${sheet.titulo}" a la papelera? Todos sus datos y códigos WR se conservarán intactos y podrás restaurarlo cuando quieras.`,
      confirmText: 'Mover a la papelera',
      variant: 'warning'
    });
    if (!confirmed) return;

    setBusySheetId(sheet.id);
    try {
      // Al ser optimista, la fila desaparece al instante y mostramos el toast con Deshacer de inmediato
      const deletePromise = onDeleteSheet(sheet.id);
      showToast(`"${sheet.titulo}" movido a la papelera`, onRestoreSheet ? sheet.id : undefined);
      await deletePromise;
    } catch {
      // useLiveSheetsData ya hace rollback y muestra alertDialog si falla
      setToast(null);
    } finally {
      setBusySheetId(null);
    }
  };

  const handleRestore = async (sheet: HojaCotejo) => {
    if (!onRestoreSheet || busySheetId) return;
    setBusySheetId(sheet.id);
    try {
      const restorePromise = onRestoreSheet(sheet.id);
      showToast(`"${sheet.titulo}" restaurado con éxito`);
      await restorePromise;
    } catch {
      setToast(null);
    } finally {
      setBusySheetId(null);
    }
  };

  const handlePermanentDelete = async (sheet: HojaCotejo) => {
    if (!onPermanentDeleteSheet || busySheetId) return;
    const confirmed = await confirmDialog({
      title: 'Eliminar definitivamente',
      message: `¡Acción irreversible! ¿Eliminar PARA SIEMPRE "${sheet.titulo}" y todos sus registros de la base de datos? Después de esto no podrá recuperarse.`,
      confirmText: 'Eliminar definitivamente',
      variant: 'danger'
    });
    if (!confirmed) return;
    setBusySheetId(sheet.id);
    try {
      const deletePromise = onPermanentDeleteSheet(sheet.id);
      showToast(`"${sheet.titulo}" eliminado definitivamente`);
      await deletePromise;
    } catch {
      setToast(null);
    } finally {
      setBusySheetId(null);
    }
  };

  const handleDuplicate = async (sheet: HojaCotejo) => {
    setMenuOpenId(null);
    if (busySheetId) return;
    setBusySheetId(sheet.id);
    try {
      await onDuplicateSheet(sheet.id);
      showToast(`Copia creada de "${sheet.titulo}"`);
    } finally {
      setBusySheetId(null);
    }
  };

  // Conteos por tipo (calculados sobre búsqueda y propietario para mostrar cantidades exactas por plantilla)
  const baseRootHojas = useMemo(() => {
    let result = hojas.filter(h => !h.libroId);

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter(h => {
        const longCode = getSheetLongCode(h.id).toLowerCase();
        const meta = resolveSheetMeta(h as HojaCotejo & { templateMode?: SheetTemplateMode });
        return (
          h.titulo.toLowerCase().includes(q) ||
          meta.label.toLowerCase().includes(q) ||
          (h.descripcion && h.descripcion.toLowerCase().includes(q)) ||
          (h.creadoPor && h.creadoPor.toLowerCase().includes(q)) ||
          longCode.includes(q)
        );
      });
    }

    if (ownerFilter === 'me' && currentUser?.nombre) {
      result = result.filter(
        h => h.creadoPor.toLowerCase() === currentUser.nombre.toLowerCase() || h.creadoPor.toLowerCase() === 'yo'
      );
    }

    return result;
  }, [hojas, searchTerm, ownerFilter, currentUser]);

  const typeCounts = useMemo(() => countSheetsByTemplateMode(baseRootHojas), [baseRootHojas]);

  // Filtrado por tipo + ordenamiento
  const filteredHojas = useMemo(() => {
    const result = [...filterSheetsByTemplateMode(baseRootHojas, typeFilter)];

    if (sortOrder === 'title') {
      result.sort((a, b) => a.titulo.localeCompare(b.titulo));
    } else if (sortOrder === 'created') {
      result.sort(
        (a, b) =>
          new Date(b.creadoEn || b.actualizadoEn).getTime() -
          new Date(a.creadoEn || a.actualizadoEn).getTime()
      );
    } else {
      result.sort(
        (a, b) =>
          new Date(b.actualizadoEn || b.creadoEn).getTime() -
          new Date(a.actualizadoEn || a.creadoEn).getTime()
      );
    }

    return result;
  }, [baseRootHojas, typeFilter, sortOrder]);

  // Elementos visibles en la Papelera (libros completos + pestañas eliminadas individualmente)
  const trashedEntries = useMemo(() => {
    const trashedRootById = new Map<string, HojaCotejo>();
    const activeBookById = new Map<string, HojaCotejo>();

    for (const h of trashedHojas) {
      if (!h.libroId) trashedRootById.set(h.id, h);
    }
    for (const h of allActiveHojas.length > 0 ? allActiveHojas : hojas) {
      if (!h.libroId) activeBookById.set(h.id, h);
    }

    let list = trashedHojas.filter(h => {
      if (!h.libroId) return true;
      const parentTrash = trashedRootById.get(h.libroId);
      // Si la pestaña se eliminó junto con su libro raíz, se agrupa bajo el libro
      if (parentTrash && parentTrash.eliminadoEn === h.eliminadoEn) return false;
      return true;
    });

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      list = list.filter(h => {
        const longCode = getSheetLongCode(h.id).toLowerCase();
        return (
          h.titulo.toLowerCase().includes(q) ||
          (h.nombreHoja && h.nombreHoja.toLowerCase().includes(q)) ||
          (h.eliminadoPorNombre && h.eliminadoPorNombre.toLowerCase().includes(q)) ||
          (h.creadoPor && h.creadoPor.toLowerCase().includes(q)) ||
          longCode.includes(q)
        );
      });
    }

    list.sort(
      (a, b) =>
        new Date(b.eliminadoEn || b.actualizadoEn || b.creadoEn).getTime() -
        new Date(a.eliminadoEn || a.actualizadoEn || a.creadoEn).getTime()
    );

    return list.map(sheet => ({
      sheet,
      parentTitle: sheet.libroId
        ? activeBookById.get(sheet.libroId)?.titulo || trashedRootById.get(sheet.libroId)?.titulo || null
        : null
    }));
  }, [trashedHojas, allActiveHojas, hojas, searchTerm]);

  const activeDateField: SheetDateField = sortOrder === 'created' ? 'creadoEn' : 'actualizadoEn';

  // Agrupación por fechas (Hoy, Ayer, Últimos 7 días, Últimos 15 días, Últimos 30 días, Anteriores)
  const groupedHojas = useMemo(
    () => groupSheetsByDateBucket(filteredHojas, undefined, activeDateField),
    [filteredHojas, activeDateField]
  );

  const cycleSortOrder = () => {
    setSortOrder((prev) =>
      prev === 'modified' ? 'created' : prev === 'created' ? 'title' : 'modified'
    );
  };

  const sortOrderLabel =
    sortOrder === 'created'
      ? 'Fecha de creación'
      : sortOrder === 'title'
        ? 'Título (A-Z)'
        : 'Última modificación';

  const renderDateGroupHeading = (label: string, count: number) => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        fontSize: '13.5px',
        fontWeight: 600,
        color: 'var(--amex-ink-muted, #5f6368)',
        padding: '6px 0',
        marginBottom: '6px',
      }}
    >
      <span>{label}</span>
      <span
        style={{
          fontSize: '11.5px',
          fontWeight: 600,
          color: 'var(--amex-ink-faint, #8c8376)',
        }}
      >
        ({count})
      </span>
    </div>
  );

  const activeMenuSheet = hojas.find(h => h.id === menuOpenId);

  return (
    <div ref={hubContainerRef} className="gsheet-hub-container">
      {/* 1. Header Superior de Google Sheets Hub */}
      <header className="gsheet-hub-header">
        <div className="gsheet-hub-header-left">
          <div
            className="gsheet-hub-logo-brand"
            onClick={() => {
              setShowTrash(false);
              setSearchTerm('');
            }}
          >
            <div className="gsheet-hub-logo-icon">
              <FileSpreadsheet size={22} />
            </div>
            <span className="gsheet-hub-brand-name">
              <strong>AMEX</strong> Excel
            </span>
          </div>
        </div>

        {/* Barra de Búsqueda Estilo Google */}
        <div className="gsheet-hub-search-bar">
          <div className="gsheet-hub-search-box">
            <Search size={18} className="gsheet-hub-search-icon" />
            <input
              type="text"
              className="gsheet-hub-search-input"
              placeholder={showTrash ? 'Buscar en la papelera...' : 'Buscar por título o código largo...'}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="gsheet-hub-search-clear"
                onClick={() => setSearchTerm('')}
                title="Borrar búsqueda"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="gsheet-hub-header-right">
          <button
            type="button"
            className="gsheet-hub-icon-btn"
            disabled={isCreatingSheet}
            onClick={() => handleSafeCreateSheet('Hoja en blanco', 'OTRO', 'BLANK')}
            title="Crear nueva hoja en blanco"
          >
            <Plus size={20} />
          </button>
          <div
            className="gsheet-hub-avatar"
            title={`Usuario actual: ${currentUser?.nombre || 'Operador Logístico'}`}
          >
            {(currentUser?.nombre || 'AMEX').charAt(0).toUpperCase()}
          </div>
        </div>
      </header>

      {/* 2. Sección: Iniciar una nueva hoja de cálculo (Plantillas) */}
      {!showTrash && (
      <section className="gsheet-hub-templates-section">
        <div className="gsheet-hub-section-inner">
          <div className="gsheet-hub-templates-header">
            <span className="gsheet-hub-templates-title">Crear una nueva hoja de cálculo</span>
            <button
              type="button"
              className="gsheet-hub-template-gallery-btn"
              onClick={() => setShowTemplates(prev => !prev)}
            >
              <span>{showTemplates ? 'Ocultar plantillas' : 'Mostrar plantillas'}</span>
              <ChevronDown
                size={14}
                style={{
                  transform: showTemplates ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease'
                }}
              />
            </button>
          </div>

          {showTemplates && (
          <div className="gsheet-hub-templates-cards">
            {/* Tarjeta 1: En Blanco (100% libre desde fila 1) */}
            <div
              className={`gsheet-hub-card-item ${isCreatingSheet ? 'opacity-60 pointer-events-none' : ''}`}
              onClick={() => handleSafeCreateSheet('Hoja en blanco', 'OTRO', 'BLANK')}
              title="Hoja de cálculo 100% vacía y libre desde la fila 1"
            >
              <div className="gsheet-hub-card-preview blank">
                <svg className="google-plus-icon" viewBox="0 0 36 36">
                  <path fill="#4285F4" d="M16 16v14h4V16h14v-4H20V0h-4v12H2v4h14z" />
                  <path fill="#34A853" d="M16 16H2v4h14v14h4V20h14v-4H20V0h-4v16z" opacity="0.85" />
                  <path fill="#FBBC05" d="M16 16v14h4V16h14v-4H20V0h-4v12H2v4h14z" opacity="0.7" />
                  <path fill="#EA4335" d="M16 16V0h4v16h14v4H20v14h-4V20H2v-4h14z" opacity="0.6" />
                </svg>
              </div>
              <span className="gsheet-hub-card-label">En blanco</span>
              <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', marginTop: '2px' }}>
                Hoja libre desde fila 1
              </span>
            </div>

            {/* Tarjeta 2: Hoja de Cotejo (Compara D contra A y B) */}
            <div
              className={`gsheet-hub-card-item ${isCreatingSheet ? 'opacity-60 pointer-events-none' : ''}`}
              onClick={() => handleSafeCreateSheet('Hoja de Cotejo', 'RECEPCION_LINCE', 'COTEJO')}
              title="Compara los códigos escaneados en Columna D contra la Columna A y B de la misma hoja"
            >
              <div className="gsheet-hub-card-preview">
                <div className="template-mock-grid">
                  <div className="template-mock-header" />
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '35%' }} />
                    <div className="template-mock-cell" style={{ width: '30%', background: '#c6f6d5' }} />
                    <div className="template-mock-cell" style={{ width: '35%', background: 'var(--amex-ok-bg, #dcfce7)' }} />
                  </div>
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '35%' }} />
                    <div className="template-mock-cell" style={{ width: '30%', background: '#c6f6d5' }} />
                    <div className="template-mock-cell" style={{ width: '35%', background: 'var(--amex-ok-bg, #dcfce7)' }} />
                  </div>
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '35%' }} />
                    <div className="template-mock-cell" style={{ width: '30%' }} />
                    <div className="template-mock-cell" style={{ width: '35%' }} />
                  </div>
                </div>
              </div>
              <span className="gsheet-hub-card-label">Hoja de Cotejo</span>
              <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', marginTop: '2px' }}>
                Compara Col D con Col A y B
              </span>
            </div>

            {/* Tarjeta 3: Escáner WR Consulta BD (Escanea WR en A y bota Nombre, Tracking, Peso y Ubicación al costado) */}
            <div
              className={`gsheet-hub-card-item ${isCreatingSheet ? 'opacity-60 pointer-events-none' : ''}`}
              onClick={() => handleSafeCreateSheet('Escáner WR Consulta BD', 'AUDITORIA', 'WR_LOOKUP')}
              title="Escanea o pega códigos WR en la Columna A y rellena automáticamente Nombre, Tracking, Peso, Ubicación y Estado desde tu almacén"
            >
              <div className="gsheet-hub-card-preview">
                <div className="template-mock-grid">
                  <div className="template-mock-header" style={{ background: '#1a73e8' }} />
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '28%', background: 'var(--amex-brand-subtle, #dbeafe)' }} />
                    <div className="template-mock-cell" style={{ width: '42%', background: 'var(--amex-ok-bg, #dcfce7)' }} />
                    <div className="template-mock-cell" style={{ width: '30%' }} />
                  </div>
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '28%', background: 'var(--amex-brand-subtle, #dbeafe)' }} />
                    <div className="template-mock-cell" style={{ width: '42%', background: 'var(--amex-ok-bg, #dcfce7)' }} />
                    <div className="template-mock-cell" style={{ width: '30%' }} />
                  </div>
                  <div className="template-mock-row">
                    <div className="template-mock-cell" style={{ width: '28%', background: 'var(--amex-brand-subtle, #dbeafe)' }} />
                    <div className="template-mock-cell" style={{ width: '42%', background: 'var(--amex-ok-bg, #dcfce7)' }} />
                    <div className="template-mock-cell" style={{ width: '30%' }} />
                  </div>
                </div>
              </div>
              <span className="gsheet-hub-card-label">Escáner WR Consulta BD</span>
              <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', marginTop: '2px' }}>
                WR → Cliente, Tracking y Ubicación
              </span>
            </div>
          </div>
          )}
        </div>
      </section>
      )}

      {/* 3. Sección: Hojas de cálculo recientes / Papelera */}
      <section className="gsheet-hub-recents-section">
        <div className="gsheet-hub-section-inner">
          <div className="gsheet-hub-recents-bar">
            <span className="gsheet-hub-group-heading" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              {showTrash ? (
                <>
                  <button
                    type="button"
                    className="gsheet-hub-dropdown-btn"
                    onClick={() => setShowTrash(false)}
                    title="Volver a hojas recientes"
                    style={{ padding: '4px 8px' }}
                  >
                    <ArrowLeft size={16} />
                    <span>Volver</span>
                  </button>
                  <Trash2 size={16} style={{ color: '#5f6368' }} />
                  <span>
                    {searchTerm
                      ? `Papelera: resultados para "${searchTerm}" (${trashedEntries.length})`
                      : `Papelera (${trashedEntries.length})`}
                  </span>
                </>
              ) : searchTerm ? (
                `Resultados para "${searchTerm}" (${filteredHojas.length})`
              ) : (
                'Hojas de cálculo recientes'
              )}
            </span>

            <div className="gsheet-hub-filters">
              {!showTrash && (
                <>
                  {/* Filtro Propietario */}
                  <button
                    type="button"
                    className="gsheet-hub-dropdown-btn"
                    onClick={() => setOwnerFilter(ownerFilter === 'all' ? 'me' : 'all')}
                    title="Filtrar por propietario"
                  >
                    <span>{ownerFilter === 'all' ? 'De cualquier propietario' : 'De mi propiedad'}</span>
                    <ChevronDown size={14} />
                  </button>

                  {/* Orden */}
                  <button
                    type="button"
                    className="gsheet-hub-dropdown-btn"
                    onClick={cycleSortOrder}
                    title="Cambiar orden y agrupación (Última modificación / Fecha de creación / Título)"
                  >
                    <ArrowUpDown size={14} />
                    <span>{sortOrderLabel}</span>
                  </button>

                  {/* Toggle de Vista: Lista / Cuadrícula */}
                  <button
                    type="button"
                    className={`gsheet-hub-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                    onClick={() => setViewMode('list')}
                    title="Vista de lista"
                  >
                    <List size={16} />
                  </button>
                  <button
                    type="button"
                    className={`gsheet-hub-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                    onClick={() => setViewMode('grid')}
                    title="Vista de cuadrícula"
                  >
                    <LayoutGrid size={16} />
                  </button>
                </>
              )}

              {/* Botón de Papelera (Soft Delete) */}
              <button
                type="button"
                className={`gsheet-hub-trash-toggle ${showTrash ? 'active' : ''}`}
                onClick={() => setShowTrash(prev => !prev)}
                title={showTrash ? 'Ver hojas activas' : 'Abrir papelera para restaurar hojas eliminadas'}
              >
                <Trash2 size={15} />
                <span>Papelera</span>
                {trashedEntries.length > 0 && (
                  <span className="gsheet-hub-trash-badge">{trashedEntries.length}</span>
                )}
              </button>
            </div>
          </div>

          {!showTrash && (
            <div className="gsheet-hub-type-tabs" role="tablist" aria-label="Separación por tipo de archivo">
              {SHEET_TYPE_FILTER_ORDER.map(filterKey => {
                const isActive = typeFilter === filterKey;
                const count = typeCounts[filterKey];
                const label =
                  filterKey === 'ALL'
                    ? 'Todos los archivos'
                    : SHEET_TEMPLATE_META[filterKey].label;
                const meta = filterKey === 'ALL' ? null : SHEET_TEMPLATE_META[filterKey];

                return (
                  <button
                    key={filterKey}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`gsheet-hub-type-tab ${isActive ? 'is-active' : ''}`}
                    onClick={() => setTypeFilter(filterKey)}
                    style={
                      isActive && meta
                        ? {
                            background: meta.badgeBg,
                            borderColor: meta.badgeBorder,
                            color: meta.badgeColor,
                          }
                        : undefined
                    }
                  >
                    {meta && (
                      <span
                        className="gsheet-hub-type-dot"
                        style={{ backgroundColor: meta.iconColor }}
                        aria-hidden="true"
                      />
                    )}
                    <span>{label}</span>
                    <span className="gsheet-hub-type-count">{count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {showTrash ? (
            <div className="gsheet-hub-trash-panel">
              <div className="gsheet-hub-trash-banner">
                <ShieldCheck size={18} style={{ flexShrink: 0, color: '#0f9d58' }} />
                <span>
                  Protección activa: al eliminar una hoja o pestaña, <strong>sus datos y códigos WR se conservan</strong> en la papelera y pueden restaurarse en cualquier momento. Solo se borran permanentemente si usas <em>Eliminar definitivamente</em> aquí.
                </span>
              </div>

              {isLoadingTrash && trashedEntries.length === 0 ? (
                <div style={{ padding: '16px 0' }}>
                  <TableSkeleton rows={3} columns={5} />
                </div>
              ) : trashedEntries.length === 0 ? (
                <div className="gsheet-hub-trash-empty">
                  <Trash2 size={40} className="text-slate-300 mx-auto mb-2" />
                  <p style={{ fontSize: '15px', fontWeight: 600, color: 'var(--amex-ink, #202124)', margin: '0 0 6px 0' }}>
                    {searchTerm ? 'No hay coincidencias en la papelera' : 'La papelera está vacía'}
                  </p>
                  <p style={{ fontSize: '13px', color: '#5f6368', margin: 0 }}>
                    {searchTerm
                      ? 'Prueba con otro término o limpia el buscador.'
                      : 'Las hojas o pestañas que elimines aparecerán aquí para poder restaurarlas.'}
                  </p>
                </div>
              ) : (
                <table className="gsheet-hub-table">
                  <thead className="gsheet-hub-table-head">
                    <tr>
                      <th style={{ width: '36%' }}>Título</th>
                      <th style={{ width: '15%' }}>Eliminado por</th>
                      <th style={{ width: '16%' }}>Fecha de creación</th>
                      <th style={{ width: '16%' }}>Fecha eliminación</th>
                      <th style={{ width: '17%', textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trashedEntries.map(({ sheet, parentTitle }) => {
                      const longCode = getSheetLongCode(sheet.id);
                      const isBusy = busySheetId === sheet.id;
                      const sheetMeta = resolveSheetMeta(sheet as HojaCotejo & { templateMode?: SheetTemplateMode });
                      return (
                        <tr key={sheet.id} className="gsheet-hub-row gsheet-hub-trash-row">
                          <td className="gsheet-hub-title-cell">
                            <FileSpreadsheet className="gsheet-hub-doc-icon" style={{ opacity: 0.55, color: sheetMeta.iconColor }} />
                            <div className="gsheet-hub-doc-meta">
                              <div className="gsheet-hub-doc-title-line">
                                <span className="gsheet-hub-doc-name">{sheet.titulo}</span>
                                {renderFixedTypeBadge(sheetMeta.mode, true)}
                                {sheet.libroId && (
                                  <span className="gsheet-hub-tab-chip">
                                    {parentTitle ? `Pestaña de "${parentTitle}"` : 'Pestaña'}
                                  </span>
                                )}
                              </div>
                              <div className="gsheet-hub-long-code-badge" style={{ opacity: 0.85 }}>
                                <span className="code-text">{longCode}</span>
                              </div>
                            </div>
                          </td>
                          <td className="gsheet-hub-owner-cell">
                            {sheet.eliminadoPorNombre || sheet.creadoPor || '—'}
                          </td>
                          <td className="gsheet-hub-time-cell">
                            {formatSheetDateTime(sheet.creadoEn)}
                          </td>
                          <td className="gsheet-hub-time-cell">
                            {formatSheetDateTime(sheet.eliminadoEn)}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div className="gsheet-hub-trash-actions">
                              {onRestoreSheet && (
                                <button
                                  type="button"
                                  className="gsheet-hub-restore-btn"
                                  disabled={isBusy}
                                  onClick={() => handleRestore(sheet)}
                                  title="Restaurar esta hoja con todos sus datos"
                                >
                                  <RotateCcw size={14} />
                                  <span>{isBusy ? 'Procesando...' : 'Restaurar'}</span>
                                </button>
                              )}
                              {onPermanentDeleteSheet && (
                                <button
                                  type="button"
                                  className="gsheet-hub-perm-delete-btn"
                                  disabled={isBusy}
                                  onClick={() => handlePermanentDelete(sheet)}
                                  title="Eliminar definitivamente (irreversible)"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ) : isLoading && hojas.length === 0 ? (
            <div style={{ padding: '16px 0' }}>
              <TableSkeleton rows={5} columns={5} />
            </div>
          ) : filteredHojas.length === 0 ? (
            <div
              style={{
                padding: '60px 20px',
                textAlign: 'center',
                background: 'var(--amex-canvas, #f8f9fa)',
                borderRadius: '8px',
                border: '1px dashed var(--amex-border, #dadce0)',
                margin: '20px 0'
              }}
            >
              <FileSpreadsheet size={42} className="text-slate-300 mx-auto mb-2" />
              <p style={{ fontSize: '15px', fontWeight: 600, color: 'var(--amex-ink, #202124)', margin: '0 0 6px 0' }}>
                No se encontraron libros de cálculo
              </p>
              <p style={{ fontSize: '13px', color: '#5f6368', margin: '0 0 16px 0' }}>
                {searchTerm
                  ? 'Intenta con otro término o borra la búsqueda.'
                  : 'Crea tu primera hoja de cálculo en blanco o con una plantilla.'}
              </p>
              <button
                type="button"
                onClick={() => handleSafeCreateSheet('Hoja de Cotejo', 'RECEPCION_LINCE', 'COTEJO')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#0f9d58',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '8px 16px',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                <Plus size={16} />
                <span>Crear Hoja de Cotejo</span>
              </button>
            </div>
          ) : viewMode === 'list' ? (
            /* Vista en Lista (agrupada por fecha) */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {groupedHojas.map(({ label: groupName, items: itemsInGroup }) => (
                <div key={groupName}>
                  {renderDateGroupHeading(groupName, itemsInGroup.length)}

                    <table className="gsheet-hub-table">
                      <thead className="gsheet-hub-table-head">
                        <tr>
                          <th style={{ width: '42%' }}>
                            <button
                              type="button"
                              className={`gsheet-hub-th-sort-btn ${sortOrder === 'title' ? 'is-active' : ''}`}
                              onClick={() => setSortOrder('title')}
                              title="Ordenar por título (A-Z)"
                            >
                              <span>Título</span>
                            </button>
                          </th>
                          <th style={{ width: '14%' }}>Propietario</th>
                          <th style={{ width: '18%' }}>
                            <button
                              type="button"
                              className={`gsheet-hub-th-sort-btn ${sortOrder === 'created' ? 'is-active' : ''}`}
                              onClick={() => setSortOrder('created')}
                              title="Ordenar y agrupar por fecha de creación"
                            >
                              <span>Fecha de creación</span>
                              {sortOrder === 'created' && <ArrowUpDown size={11} />}
                            </button>
                          </th>
                          <th style={{ width: '18%' }}>
                            <button
                              type="button"
                              className={`gsheet-hub-th-sort-btn ${sortOrder === 'modified' ? 'is-active' : ''}`}
                              onClick={() => setSortOrder('modified')}
                              title="Ordenar y agrupar por última modificación"
                            >
                              <span>Última modificación</span>
                              {sortOrder === 'modified' && <ArrowUpDown size={11} />}
                            </button>
                          </th>
                          <th style={{ width: '8%', textAlign: 'right' }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {itemsInGroup.map(sheet => {
                          const longCode = getSheetLongCode(sheet.id);
                          const sheetMeta = resolveSheetMeta(sheet as HojaCotejo & { templateMode?: SheetTemplateMode });

                          return (
                            <tr
                              key={sheet.id}
                              className="gsheet-hub-row"
                              onClick={() => onOpenSheet(sheet.id)}
                            >
                              <td className="gsheet-hub-title-cell">
                                <FileSpreadsheet className="gsheet-hub-doc-icon" style={{ color: sheetMeta.iconColor }} />
                                <div className="gsheet-hub-doc-meta">
                                  <div className="gsheet-hub-doc-title-line">
                                    <span className="gsheet-hub-doc-name">{sheet.titulo}</span>
                                    {renderFixedTypeBadge(sheetMeta.mode, true)}
                                    <span title="Libro colaborativo" style={{ display: 'inline-flex', alignItems: 'center' }}>
                                      <Users size={14} className="gsheet-hub-shared-icon" />
                                    </span>
                                  </div>

                                  {/* Badge del Código Largo de Google Sheets con botón copiar */}
                                  <div
                                    className="gsheet-hub-long-code-badge"
                                    onClick={e => handleCopyLongCode(e, sheet)}
                                    title="Código largo único del libro (clic para copiar)"
                                  >
                                    <span className="code-text">{longCode}</span>
                                    <button type="button" className="gsheet-hub-copy-code-btn">
                                      {copiedCodeId === sheet.id ? <Check size={11} /> : <Copy size={11} />}
                                    </button>
                                  </div>
                                </div>
                              </td>

                              <td className="gsheet-hub-owner-cell">
                                {sheet.creadoPor === currentUser?.nombre ? 'yo' : sheet.creadoPor || 'me'}
                              </td>

                              <td className="gsheet-hub-time-cell" title="Fecha y hora de creación">
                                {formatSheetDateTime(sheet.creadoEn)}
                              </td>

                              <td className="gsheet-hub-time-cell" title="Última modificación registrada">
                                {formatSheetDateTime(sheet.actualizadoEn || sheet.creadoEn)}
                              </td>

                              <td
                                className="gsheet-hub-actions-cell"
                                onClick={e => e.stopPropagation()}
                              >
                                <div className="gsheet-hub-row-actions">
                                  <button
                                    type="button"
                                    className="gsheet-hub-quick-rename-btn"
                                    onClick={e => handleRename(sheet, e)}
                                    title="Renombrar libro"
                                  >
                                    <Edit2 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="gsheet-hub-quick-trash-btn"
                                    onClick={e => handleDelete(sheet, e)}
                                    title="Mover a la papelera"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    data-hub-menu-trigger="true"
                                    className="gsheet-hub-more-btn"
                                    onMouseDown={e => e.stopPropagation()}
                                    onClick={e => handleOpenContextMenu(e, sheet.id)}
                                    title="Más opciones del libro"
                                  >
                                    <MoreVertical size={16} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
              ))}
            </div>
          ) : (
            /* Vista en Cuadrícula (Cards agrupadas por fecha) */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {groupedHojas.map(({ label: groupName, items: itemsInGroup }) => (
                <div key={groupName}>
                  {renderDateGroupHeading(groupName, itemsInGroup.length)}
                  <div className="gsheet-hub-grid">
                    {itemsInGroup.map(sheet => {
                const longCode = getSheetLongCode(sheet.id);
                const sheetMeta = resolveSheetMeta(sheet as HojaCotejo & { templateMode?: SheetTemplateMode });

                return (
                  <div
                    key={sheet.id}
                    className="gsheet-hub-grid-card"
                    onClick={() => onOpenSheet(sheet.id)}
                  >
                    <div className="gsheet-hub-grid-thumbnail">
                      <div className="template-mock-grid">
                        <div className="template-mock-header" style={{ background: sheetMeta.iconColor }} />
                        <div className="template-mock-row">
                          <div className="template-mock-cell" style={{ width: '40%' }} />
                          <div className="template-mock-cell" style={{ width: '60%' }} />
                        </div>
                        <div className="template-mock-row">
                          <div className="template-mock-cell" style={{ width: '40%' }} />
                          <div className="template-mock-cell" style={{ width: '60%' }} />
                        </div>
                      </div>
                    </div>

                    <div className="gsheet-hub-grid-details">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                          <FileSpreadsheet size={16} style={{ color: sheetMeta.iconColor, flexShrink: 0 }} />
                          <span className="gsheet-hub-grid-title">{sheet.titulo}</span>
                        </div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                          <button
                            type="button"
                            className="gsheet-hub-quick-rename-btn"
                            onClick={e => handleRename(sheet, e)}
                            title="Renombrar libro"
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            type="button"
                            data-hub-menu-trigger="true"
                            className="gsheet-hub-more-btn"
                            onMouseDown={e => e.stopPropagation()}
                            onClick={e => handleOpenContextMenu(e, sheet.id)}
                          >
                            <MoreVertical size={14} />
                          </button>
                        </div>
                      </div>

                      <div style={{ marginTop: '4px' }}>
                        {renderFixedTypeBadge(sheetMeta.mode, true)}
                      </div>

                      <div
                        className="gsheet-hub-long-code-badge"
                        style={{ marginTop: '4px' }}
                        onClick={e => handleCopyLongCode(e, sheet)}
                      >
                        <span className="code-text" style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {longCode}
                        </span>
                        {copiedCodeId === sheet.id ? <Check size={11} /> : <Copy size={11} />}
                      </div>

                      <div className="gsheet-hub-grid-times">
                        <span className="gsheet-hub-grid-time" title="Fecha de creación">
                          Creado: {formatSheetDateTime(sheet.creadoEn)}
                        </span>
                        <span className="gsheet-hub-grid-time" title="Última modificación">
                          Mod.: {formatSheetDateTime(sheet.actualizadoEn || sheet.creadoEn)}
                        </span>
                      </div>
                    </div>
                  </div>
                    );
                  })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Menú Contextual Flotante de Acciones */}
      {menuOpenId && activeMenuSheet && (
        <div
          ref={menuRef}
          className="gsheet-hub-context-menu"
          style={{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }}
        >
          <button
            type="button"
            className="gsheet-hub-menu-option"
            onClick={() => {
              setMenuOpenId(null);
              onOpenSheet(activeMenuSheet.id);
            }}
          >
            <ExternalLink size={15} />
            <span>Abrir hoja de cálculo</span>
          </button>

          <button
            type="button"
            className="gsheet-hub-menu-option"
            onClick={e => handleCopyLongCode(e, activeMenuSheet)}
          >
            <Copy size={15} />
            <span>Copiar código largo</span>
          </button>

          <button
            type="button"
            className="gsheet-hub-menu-option"
            onClick={e => handleCopyLink(e, activeMenuSheet)}
          >
            <ExternalLink size={15} />
            <span>Copiar enlace para compartir</span>
          </button>

          <div className="gsheet-hub-menu-divider" />

          <button
            type="button"
            className="gsheet-hub-menu-option"
            onClick={() => handleRename(activeMenuSheet)}
          >
            <Edit2 size={15} />
            <span>Cambiar nombre</span>
          </button>

          <button
            type="button"
            className="gsheet-hub-menu-option"
            onClick={() => handleDuplicate(activeMenuSheet)}
          >
            <Copy size={15} />
            <span>Crear una copia</span>
          </button>

          <div className="gsheet-hub-menu-divider" />

          <button
            type="button"
            className="gsheet-hub-menu-option danger"
            onClick={() => handleDelete(activeMenuSheet)}
          >
            <Trash2 size={15} />
            <span>Mover a la papelera</span>
          </button>
        </div>
      )}

      {/* Toast Flotante de Notificaciones (con botón Deshacer para borrados) */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#323232',
            color: '#ffffff',
            padding: '10px 18px',
            borderRadius: '6px',
            fontSize: '13.5px',
            boxShadow: '0 4px 14px rgba(0,0,0,0.32)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <Check size={16} className="text-emerald-400" />
          <span>{toast.message}</span>
          {toast.undoSheetId && onRestoreSheet && (
            <button
              type="button"
              className="gsheet-hub-toast-undo-btn"
              onClick={async () => {
                const idToRestore = toast.undoSheetId!;
                setToast(null);
                if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
                try {
                  const restorePromise = onRestoreSheet(idToRestore);
                  showToast('Hoja restaurada con éxito');
                  await restorePromise;
                } catch {
                  setToast(null);
                }
              }}
            >
              <RotateCcw size={13} />
              <span>Deshacer</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
