'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Copy,
  ChevronDown,
  Camera,
  FileText,
  Columns,
  Hash,
  Check,
  Loader2,
  Sparkles
} from 'lucide-react';
import { Paquete } from '@/types';
import {
  copyPackagesTableAsImage,
  preloadPackagesTableLogo
} from '../utils/clipboardTableImage';
import { downloadLocationReportPdf } from '../utils/locationReportPdf';
import {
  copyTextToClipboard,
  formatClientAndWrTabbed,
  formatOnlyWrs
} from '../utils/clipboardFormats';
import { alertDialog } from '@/lib/dialog';
import { soundEffects } from '@/lib/audio/soundEffects';

export interface ClipboardCopyDropdownProps {
  paquetes: Paquete[];
  filteredPaquetes: Paquete[];
  selectedIds: string[];
  className?: string;
}

export default function ClipboardCopyDropdown({
  paquetes,
  filteredPaquetes,
  selectedIds,
  className = ''
}: ClipboardCopyDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copying' | 'copied'>('idle');
  const [copiedLabel, setCopiedLabel] = useState<string>('¡Copiado!');
  const [scope, setScope] = useState<'auto' | 'selected' | 'filtered' | 'all'>('auto');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Conteo de paquetes
  const totalCount = paquetes.length;
  const filteredCount = filteredPaquetes.length;
  const selectedCount = selectedIds.length;

  // Ámbito efectivo actual
  const effectiveScope =
    scope === 'auto'
      ? selectedCount > 0
        ? 'selected'
        : 'filtered'
      : scope;

  // Lista de paquetes sobre los que se operará
  const activePackages =
    effectiveScope === 'selected'
      ? paquetes.filter(p => selectedIds.includes(p.id))
      : effectiveScope === 'all'
      ? paquetes
      : filteredPaquetes;

  // Cerrar dropdown al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      void preloadPackagesTableLogo();
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Manejador para copiar imagen (Canvas Render)
  const handleCopyImage = async () => {
    if (activePackages.length === 0) {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Portapapeles',
        message: 'No hay paquetes disponibles en la selección o vista actual para copiar.',
        variant: 'warning'
      });
      return;
    }

    setIsOpen(false);
    setCopyStatus('copying');
    try {
      const res = await copyPackagesTableAsImage(activePackages);
      if (res.success) {
        soundEffects.playSuccess();
        setCopiedLabel(
          res.fallbackDownloaded
            ? `¡PNG Descargado (${res.count})!`
            : res.truncated
            ? `¡Imagen (${res.count}/${activePackages.length})! Usa PDF`
            : `¡Imagen Copiada (${res.count})!`
        );
        setCopyStatus('copied');
        setTimeout(() => setCopyStatus('idle'), 3500);
      } else {
        soundEffects.playNotFound();
        await alertDialog({
          title: 'Error al Copiar Imagen',
          message: res.error || 'No se pudo generar o copiar la imagen de la tabla.',
          variant: 'danger'
        });
        setCopyStatus('idle');
      }
    } catch {
      soundEffects.playNotFound();
      setCopyStatus('idle');
    }
  };

  // Manejador para descargar Reporte PDF A4 Vertical agrupado por ubicación
  const handleDownloadPdf = async () => {
    if (activePackages.length === 0) {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Reporte PDF de Ubicación',
        message: 'No hay paquetes disponibles en la selección o vista actual para descargar el PDF.',
        variant: 'warning'
      });
      return;
    }

    setIsOpen(false);
    setCopyStatus('copying');
    try {
      const res = await downloadLocationReportPdf(activePackages, {
        scope: effectiveScope
      });
      if (res.success) {
        soundEffects.playSuccess();
        setCopiedLabel(`¡PDF Descargado (${res.count})!`);
        setCopyStatus('copied');
        setTimeout(() => setCopyStatus('idle'), 3500);
      } else {
        soundEffects.playNotFound();
        await alertDialog({
          title: 'Error al Generar PDF',
          message: res.error || 'No se pudo generar o descargar el reporte PDF de ubicación.',
          variant: 'danger'
        });
        setCopyStatus('idle');
      }
    } catch {
      soundEffects.playNotFound();
      setCopyStatus('idle');
    }
  };

  // Manejador para copiar 2 columnas: Nombre a la izquierda y WR a la derecha (Tabulado para Excel)
  const handleCopyTwoColumns = async () => {
    if (activePackages.length === 0) {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Portapapeles',
        message: 'No hay paquetes disponibles para copiar en la opción seleccionada.',
        variant: 'warning'
      });
      return;
    }

    setIsOpen(false);
    const textToCopy = formatClientAndWrTabbed(activePackages);
    const ok = await copyTextToClipboard(textToCopy);
    if (ok) {
      soundEffects.playSuccess();
      setCopiedLabel(`¡${activePackages.length} pares Nombre-WR copiados!`);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 3000);
    } else {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Error de Portapapeles',
        message: 'El navegador bloqueó el acceso al portapapeles. Intenta conceder permisos.',
        variant: 'danger'
      });
    }
  };

  // Manejador para copiar únicamente la columna de códigos WR (1 por línea, sin nombre)
  const handleCopyOnlyWrs = async () => {
    const textToCopy = formatOnlyWrs(activePackages);
    const wrCount = textToCopy ? textToCopy.split('\n').length : 0;

    if (wrCount === 0) {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Portapapeles',
        message: 'No hay códigos WR disponibles en la selección o vista actual para copiar.',
        variant: 'warning'
      });
      return;
    }

    setIsOpen(false);
    const ok = await copyTextToClipboard(textToCopy);
    if (ok) {
      soundEffects.playSuccess();
      setCopiedLabel(`¡${wrCount} ${wrCount === 1 ? 'WR copiado' : 'WRs copiados'}!`);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 3000);
    } else {
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Error de Portapapeles',
        message: 'El navegador bloqueó el acceso al portapapeles. Intenta conceder permisos.',
        variant: 'danger'
      });
    }
  };

  const itemHover = (e: React.MouseEvent<HTMLButtonElement>, isHover: boolean) => {
    e.currentTarget.style.background = isHover ? 'var(--amex-surface-hover, #f8fafc)' : 'transparent';
  };

  return (
    <div ref={dropdownRef} className={`relative inline-block ${className}`} style={{ position: 'relative' }}>
      {/* Botón Principal Desplegable */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        disabled={copyStatus === 'copying'}
        className="btn"
        style={{
          background: copyStatus === 'copied' ? 'var(--amex-ok-bg, #ecfdf5)' : 'var(--amex-surface, #ffffff)',
          border: copyStatus === 'copied' ? '1px solid #10b981' : '1px solid var(--amex-border-strong, #cbd5e1)',
          color: copyStatus === 'copied' ? 'var(--amex-ok, #065f46)' : 'var(--amex-ink, #1e293b)',
          height: '33px',
          padding: '0 12px',
          borderRadius: '8px',
          fontSize: '12px',
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          cursor: copyStatus === 'copying' ? 'wait' : 'pointer',
          transition: 'all 0.15s ease',
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
        }}
        title="Copiar imagen corporativa para WhatsApp, descargar reporte PDF de ubicación o copiar texto en múltiples formatos"
      >
        {copyStatus === 'copying' ? (
          <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin" />
        ) : copyStatus === 'copied' ? (
          <Check className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-emerald-600" />
        )}

        <span>
          {copyStatus === 'copying'
            ? 'Generando...'
            : copyStatus === 'copied'
            ? copiedLabel
            : selectedCount > 0
            ? `Copiar Datos (${selectedCount})`
            : 'Copiar / Portapapeles'}
        </span>

        <ChevronDown
          className="w-3.5 h-3.5 text-slate-500"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease'
          }}
        />
      </button>

      {/* Menú Desplegable con Opciones de Copiado */}
      {isOpen && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 'calc(100% + 6px)',
            width: '330px',
            maxWidth: 'calc(100vw - 32px)',
            background: 'var(--amex-surface, #ffffff)',
            borderRadius: '10px',
            border: '1px solid var(--amex-border, #e2e8f0)',
            boxShadow: '0 12px 28px -4px rgba(0, 0, 0, 0.16), 0 8px 10px -6px rgba(0, 0, 0, 0.08)',
            padding: '6px',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            animation: 'fadeIn 0.15s ease-out'
          }}
        >
          {/* Encabezado y Selector de Alcance (Scope) */}
          <div
            style={{
              padding: '6px 8px 8px 8px',
              borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
              marginBottom: '4px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Opciones de Copiado
              </span>
              <span style={{ fontSize: '10px', fontWeight: 800, color: '#059669', background: 'var(--amex-ok-bg, #ecfdf5)', padding: '1.5px 6px', borderRadius: '4px', border: '1px solid var(--amex-ok-border, #a7f3d0)' }}>
                {activePackages.length} {activePackages.length === 1 ? 'bulto' : 'bultos'}
              </span>
            </div>

            {/* Selector de ámbito de copiado */}
            <div style={{ display: 'flex', gap: '3px', background: 'var(--amex-surface-subtle, #f1f5f9)', padding: '2px', borderRadius: '6px' }}>
              <button
                type="button"
                onClick={() => setScope('selected')}
                disabled={selectedCount === 0}
                style={{
                  flex: 1,
                  border: 'none',
                  background: effectiveScope === 'selected' ? 'var(--amex-surface, #ffffff)' : 'transparent',
                  color: effectiveScope === 'selected' ? 'var(--amex-ink, #1e293b)' : 'var(--amex-ink-muted, #64748b)',
                  fontWeight: effectiveScope === 'selected' ? 800 : 600,
                  fontSize: '10.5px',
                  padding: '3px 4px',
                  borderRadius: '5px',
                  cursor: selectedCount === 0 ? 'not-allowed' : 'pointer',
                  opacity: selectedCount === 0 ? 0.45 : 1,
                  boxShadow: effectiveScope === 'selected' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                  transition: 'all 0.12s ease'
                }}
                title={selectedCount === 0 ? 'Selecciona paquetes con las casillas para activar' : `Copiar los ${selectedCount} paquetes seleccionados`}
              >
                Selección ({selectedCount})
              </button>

              <button
                type="button"
                onClick={() => setScope('filtered')}
                style={{
                  flex: 1,
                  border: 'none',
                  background: effectiveScope === 'filtered' ? 'var(--amex-surface, #ffffff)' : 'transparent',
                  color: effectiveScope === 'filtered' ? 'var(--amex-ink, #1e293b)' : 'var(--amex-ink-muted, #64748b)',
                  fontWeight: effectiveScope === 'filtered' ? 800 : 600,
                  fontSize: '10.5px',
                  padding: '3px 4px',
                  borderRadius: '5px',
                  cursor: 'pointer',
                  boxShadow: effectiveScope === 'filtered' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                  transition: 'all 0.12s ease'
                }}
                title={`Copiar los ${filteredCount} paquetes visibles con filtros actuales`}
              >
                Vista ({filteredCount})
              </button>

              <button
                type="button"
                onClick={() => setScope('all')}
                style={{
                  flex: 1,
                  border: 'none',
                  background: effectiveScope === 'all' ? 'var(--amex-surface, #ffffff)' : 'transparent',
                  color: effectiveScope === 'all' ? 'var(--amex-ink, #1e293b)' : 'var(--amex-ink-muted, #64748b)',
                  fontWeight: effectiveScope === 'all' ? 800 : 600,
                  fontSize: '10.5px',
                  padding: '3px 4px',
                  borderRadius: '5px',
                  cursor: 'pointer',
                  boxShadow: effectiveScope === 'all' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                  transition: 'all 0.12s ease'
                }}
                title={`Copiar todo el inventario activo (${totalCount} paquetes)`}
              >
                Todo ({totalCount})
              </button>
            </div>
          </div>

          {/* 1. Opción: Imagen Corporativa para WhatsApp */}
          <button
            type="button"
            onClick={handleCopyImage}
            style={dropdownButtonStyle}
            onMouseEnter={e => itemHover(e, true)}
            onMouseLeave={e => itemHover(e, false)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={iconBoxStyle('var(--amex-ok-bg, #ecfdf5)', 'var(--amex-ok, #059669)')}>
                <Camera className="w-4 h-4 text-emerald-600" />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)', fontSize: '12px' }}>
                  Copiar Imagen de Tabla (WhatsApp)
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                  Render HD con logo oficial, WR, cliente, peso y ubicación{activePackages.length > 100 ? ' (máx. 100 en imagen)' : ''}
                </div>
              </div>
            </div>
          </button>

          <div style={{ height: '1px', background: 'var(--amex-surface-subtle, #f1f5f9)', margin: '4px 0' }} />

          {/* 2. Opción: Descargar Reporte PDF de Ubicación (A4 Vertical, sin límite) */}
          <button
            type="button"
            onClick={handleDownloadPdf}
            style={dropdownButtonStyle}
            onMouseEnter={e => itemHover(e, true)}
            onMouseLeave={e => itemHover(e, false)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={iconBoxStyle('var(--amex-danger-bg, #fff1f2)', 'var(--amex-danger, #be123c)')}>
                <FileText className="w-4 h-4" style={{ color: 'var(--amex-danger, #be123c)' }} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)', fontSize: '12px' }}>
                  Descargar Reporte PDF (Ubicación)
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                  A4 vertical agrupado por ubicación, sin límite de 100 bultos
                </div>
              </div>
            </div>
          </button>

          <div style={{ height: '1px', background: 'var(--amex-surface-subtle, #f1f5f9)', margin: '4px 0' }} />

          {/* 2. Opción: 2 Columnas: Nombre a la izquierda y WR a la derecha (Tabulado para Excel) */}
          <button
            type="button"
            onClick={handleCopyTwoColumns}
            style={dropdownButtonStyle}
            onMouseEnter={e => itemHover(e, true)}
            onMouseLeave={e => itemHover(e, false)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={iconBoxStyle('var(--amex-brand-subtle, #eff6ff)', 'var(--amex-brand, #2563eb)')}>
                <Columns className="w-4 h-4 text-blue-600" />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)', fontSize: '12px' }}>
                  2 Columnas: Nombre + WR (Excel)
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                  Nombre a la izq. y WR a la der. (pega en 2 columnas separadas)
                </div>
              </div>
            </div>
          </button>

          <div style={{ height: '1px', background: 'var(--amex-surface-subtle, #f1f5f9)', margin: '4px 0' }} />

          {/* 3. Opción: Solo Columna WR (1 código por línea, sin nombre) */}
          <button
            type="button"
            onClick={handleCopyOnlyWrs}
            style={dropdownButtonStyle}
            onMouseEnter={e => itemHover(e, true)}
            onMouseLeave={e => itemHover(e, false)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={iconBoxStyle('var(--amex-amber-bg)', 'var(--amex-amber)')}>
                <Hash className="w-4 h-4" style={{ color: 'var(--amex-amber)' }} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)', fontSize: '12px' }}>
                  Solo Columna WR (sin nombre)
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                  1 código por línea, listo para Cobros Rápidos o Excel
                </div>
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

const dropdownButtonStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  padding: '6px 8px',
  border: 'none',
  background: 'transparent',
  borderRadius: '7px',
  cursor: 'pointer',
  transition: 'background 0.12s ease',
  textAlign: 'left'
};

const iconBoxStyle = (bg: string, _color: string): React.CSSProperties => ({
  width: '28px',
  height: '28px',
  borderRadius: '6px',
  background: bg,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0
});
