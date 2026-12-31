'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  FileSpreadsheet,
  ChevronDown,
  Filter,
  Layers,
  Inbox,
  Package,
  Truck,
  CheckCircle2,
  CheckSquare,
  MapPin,
  Loader2
} from 'lucide-react';
import { Paquete } from '@/types';
import { exportPaquetesToExcel } from '@/lib/excelExport';
import {
  exportEnAlmacenPivotReport,
  filterEnAlmacenByLocation,
  formatWarehouseLocationTag,
  hasActiveWarehouseLocationFilter,
} from '@/lib/excelPivotReport';
import { alertDialog } from '@/lib/dialog';
import { inventoryService } from '../services/inventory.service';

export interface ExcelExportDropdownProps {
  paquetes: Paquete[];
  filteredPaquetes: Paquete[];
  selectedIds: string[];
  locationFilter?: string;
  shelfFilter?: string[];
  floorFilter?: string;
}

export default function ExcelExportDropdown({
  paquetes,
  filteredPaquetes,
  selectedIds,
  locationFilter = 'ALL',
  shelfFilter = [],
  floorFilter = 'ALL',
}: ExcelExportDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isGeneratingPivot, setIsGeneratingPivot] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportingLabel, setExportingLabel] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Contadores dinámicos
  const totalCount = paquetes.length;
  const filteredCount = filteredPaquetes.length;
  const selectedCount = selectedIds.length;
  const activasCount = paquetes.filter(p => p.estadoAmex !== 'entregado' && p.ubicacionActual !== 'Entregado').length;
  const enAlmacenCount = paquetes.filter(p => p.estadoAmex === 'en_almacen' || p.estadoAmex === 'recibido' || p.estadoAmex === 'listo_recojo').length;
  const enRutaCount = paquetes.filter(p => p.estadoAmex === 'en_ruta').length;
  const entregadoCount = paquetes.filter(p => p.estadoAmex === 'entregado').length;

  const locationFilterState = { shelfFilter, floorFilter, locationFilter };
  const hasLocationFilters = hasActiveWarehouseLocationFilter(locationFilterState);
  const locationTag = formatWarehouseLocationTag(locationFilterState);
  const enAlmacenLocationCount = hasLocationFilters
    ? filterEnAlmacenByLocation(paquetes, locationFilterState).length
    : enAlmacenCount;

  // Cerrar al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleExport = async (type: string) => {
    setIsOpen(false);
    setIsExporting(true);

    try {
      switch (type) {
        case 'pivot_en_almacen_location': {
          setExportingLabel(`Consultando almacén (${locationTag.displayLabel})...`);
          setIsGeneratingPivot(true);
          let dataAlmacen: Paquete[] = [];
          try {
            dataAlmacen = await inventoryService.getPaquetesEnAlmacen();
          } catch (e) {
            console.warn('Fallback local para reporte analítico por ubicación:', e);
            dataAlmacen = paquetes.filter(
              p => p.estadoAmex === 'en_almacen' || p.estadoAmex === 'recibido' || p.estadoAmex === 'listo_recojo'
            );
          }

          const filteredByLoc = filterEnAlmacenByLocation(dataAlmacen, locationFilterState);
          if (filteredByLoc.length === 0) {
            alertDialog({
              title: 'Exportación vacía',
              message: `No hay paquetes en estado "En Almacén" para la ubicación seleccionada (${locationTag.displayLabel}).`,
              variant: 'warning'
            });
            break;
          }
          await exportEnAlmacenPivotReport(filteredByLoc, { locationTag: locationTag.fileTag });
          break;
        }

        case 'pivot_en_almacen': {
          setExportingLabel('Consultando paquetes en almacén...');
          setIsGeneratingPivot(true);
          let dataAlmacen: Paquete[] = [];
          try {
            dataAlmacen = await inventoryService.getPaquetesEnAlmacen();
          } catch (e) {
            console.warn('Fallback local para reporte analítico:', e);
            dataAlmacen = paquetes.filter(p => p.estadoAmex === 'en_almacen' || p.estadoAmex === 'recibido' || p.estadoAmex === 'listo_recojo');
          }

          if (dataAlmacen.length === 0) {
            alertDialog({
              title: 'Exportación vacía',
              message: 'No hay paquetes en estado "En Almacén" o "Recibido" para generar el reporte.',
              variant: 'warning'
            });
            break;
          }
          await exportEnAlmacenPivotReport(dataAlmacen);
          break;
        }

        case 'recibido':
        case 'en_almacen': {
          setExportingLabel('Descargando inventario en almacén...');
          let dataAlmacen: Paquete[] = [];
          try {
            dataAlmacen = await inventoryService.getPaquetesEnAlmacen();
          } catch (e) {
            console.warn('Fallback local para exportación en almacén:', e);
            dataAlmacen = paquetes.filter(p => p.estadoAmex === 'en_almacen' || p.estadoAmex === 'recibido' || p.estadoAmex === 'listo_recojo');
          }
          exportPaquetesToExcel(dataAlmacen, 'Inventario_AMEX_Solo_EnAlmacen');
          break;
        }

        case 'activas': {
          setExportingLabel('Descargando existencias activas...');
          let dataActivas: Paquete[] = [];
          try {
            dataActivas = await inventoryService.getPaquetesActivos();
          } catch (e) {
            console.warn('Fallback local para existencias activas:', e);
            dataActivas = paquetes.filter(p => p.estadoAmex !== 'entregado' && p.ubicacionActual !== 'Entregado');
          }
          exportPaquetesToExcel(dataActivas, 'Inventario_AMEX_Solo_Existencias_Activas');
          break;
        }

        case 'all': {
          setExportingLabel('Descargando inventario completo...');
          let dataAll: Paquete[] = [];
          try {
            dataAll = await inventoryService.getAllPaquetes();
          } catch (e) {
            console.warn('Fallback local para inventario completo:', e);
            dataAll = paquetes;
          }
          exportPaquetesToExcel(dataAll, 'Inventario_Completo_AMEX');
          break;
        }

        case 'filtered':
          exportPaquetesToExcel(filteredPaquetes, 'Inventario_Vista_Actual');
          break;

        case 'en_ruta':
          exportPaquetesToExcel(
            paquetes.filter(p => p.estadoAmex === 'en_ruta'),
            'Inventario_AMEX_Solo_EnRuta'
          );
          break;

        case 'entregado':
          exportPaquetesToExcel(
            paquetes.filter(p => p.estadoAmex === 'entregado'),
            'Inventario_AMEX_Solo_Entregados'
          );
          break;

        case 'selected':
          exportPaquetesToExcel(
            paquetes.filter(p => selectedIds.includes(p.id)),
            'Inventario_AMEX_Seleccionados'
          );
          break;

        default:
          exportPaquetesToExcel(filteredPaquetes, 'Inventario_AMEX');
      }
    } catch (err: any) {
      console.error('Error al exportar inventario:', err);
      alertDialog({
        title: 'Error al exportar',
        message: err?.message || 'Ocurrió un error inesperado al generar el archivo Excel.',
        variant: 'danger'
      });
    } finally {
      setIsExporting(false);
      setIsGeneratingPivot(false);
      setExportingLabel('');
    }
  };

  return (
    <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="btn"
        style={{
          background: 'var(--amex-ok-bg, #f0fdf4)',
          border: '1px solid var(--amex-ok-border, #86efac)',
          color: 'var(--amex-ok, #15803d)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          height: '33px',
          padding: '0 12px',
          borderRadius: '8px',
          fontSize: '12px',
          fontWeight: 700,
          boxShadow: '0 1px 2px rgba(22, 101, 52, 0.08)',
          cursor: 'pointer',
          transition: 'all 0.15s ease'
        }}
        title="Exportar inventario en formato Excel con filtros o agrupaciones"
      >
        {isExporting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>{exportingLabel || 'Exportando...'}</span>
          </>
        ) : (
          <>
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Exportar Excel (.xlsx)</span>
          </>
        )}
        <ChevronDown
          className="w-3.5 h-3.5 text-emerald-700"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease'
          }}
        />
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 'calc(100% + 6px)',
            width: '308px',
            maxWidth: 'calc(100vw - 32px)',
            background: 'var(--amex-surface, #ffffff)',
            borderRadius: '10px',
            border: '1px solid var(--amex-border, #e2e8f0)',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 8px 10px -6px rgba(0, 0, 0, 0.06)',
            padding: '6px',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
            gap: '2px'
          }}
        >
          <div
            style={{
              padding: '6px 10px',
              fontSize: '11px',
              fontWeight: 800,
              color: 'var(--amex-ink-muted, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)'
            }}
          >
            Opciones de Exportación
          </div>

          {/* 1. Vista Actual Filtrada */}
          <button
            type="button"
            onClick={() => handleExport('filtered')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Filter className="w-4 h-4 text-blue-600" />
              <span style={{ fontWeight: 700, color: 'var(--amex-ink, #1e293b)', fontSize: '12px' }}>Vista Actual (Filtros)</span>
            </div>
            <span style={badgeStyle('#eff6ff', '#1d4ed8')}>{filteredCount}</span>
          </button>

          {/* 2. Todo el Inventario */}
          <button
            type="button"
            onClick={() => handleExport('all')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Layers className="w-4 h-4 text-indigo-600" />
              <span style={{ fontWeight: 700, color: 'var(--amex-ink, #1e293b)', fontSize: '12px' }}>Todo el Inventario</span>
            </div>
            <span style={badgeStyle('#f1f5f9', '#475569')}>{totalCount}</span>
          </button>

          {/* 3. Solo Existencias Activas (Custodia) */}
          <button
            type="button"
            onClick={() => handleExport('activas')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Inbox className="w-4 h-4 text-emerald-600" />
              <span style={{ fontWeight: 700, color: 'var(--amex-ink, #1e293b)', fontSize: '12px' }}>Solo Existencias Activas</span>
            </div>
            <span style={badgeStyle('#ecfdf5', '#047857')}>{activasCount}</span>
          </button>


          {/* 3. Solo Seleccionados */}
          <button
            type="button"
            onClick={() => handleExport('selected')}
            disabled={selectedCount === 0}
            style={{
              ...dropdownItemStyle,
              opacity: selectedCount === 0 ? 0.45 : 1,
              cursor: selectedCount === 0 ? 'not-allowed' : 'pointer'
            }}
            onMouseEnter={e => {
              if (selectedCount > 0) e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)';
            }}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckSquare className="w-4 h-4 text-purple-600" />
              <span style={{ fontWeight: 700, color: 'var(--amex-ink, #1e293b)', fontSize: '12px' }}>Solo Seleccionados</span>
            </div>
            <span style={badgeStyle('#f3e8ff', '#7e22ce')}>{selectedCount}</span>
          </button>

          <div style={{ height: '1px', background: 'var(--amex-surface-subtle, #f1f5f9)', margin: '4px 0' }} />

          <div
            style={{
              padding: '4px 10px',
              fontSize: '10.5px',
              fontWeight: 800,
              color: 'var(--amex-ink-faint, #94a3b8)',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}
          >
            Por Estado AMEX
          </div>

          {/* 4. En Almacén */}
          <button
            type="button"
            onClick={() => handleExport('en_almacen')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Package className="w-4 h-4 text-indigo-600" />
              <span style={{ fontWeight: 600, color: 'var(--amex-ink-secondary, #334155)', fontSize: '12px' }}>Solo En Almacén</span>
            </div>
            <span style={badgeStyle('#e0e7ff', '#3730a3')}>{enAlmacenCount}</span>
          </button>

          {/* 6. En Ruta */}
          <button
            type="button"
            onClick={() => handleExport('en_ruta')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Truck className="w-4 h-4 text-purple-600" />
              <span style={{ fontWeight: 600, color: 'var(--amex-ink-secondary, #334155)', fontSize: '12px' }}>Solo En Ruta</span>
            </div>
            <span style={badgeStyle('#f3e8ff', '#6b21a8')}>{enRutaCount}</span>
          </button>

          {/* 8. Entregados */}
          <button
            type="button"
            onClick={() => handleExport('entregado')}
            style={dropdownItemStyle}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span style={{ fontWeight: 600, color: 'var(--amex-ink-secondary, #334155)', fontSize: '12px' }}>Solo Entregados</span>
            </div>
            <span style={badgeStyle('#dcfce7', '#15803d')}>{entregadoCount}</span>
          </button>

          <div style={{ height: '1px', background: 'var(--amex-surface-subtle, #f1f5f9)', margin: '4px 0' }} />

          <div
            style={{
              padding: '4px 10px',
              fontSize: '10.5px',
              fontWeight: 800,
              color: 'var(--amex-ink-faint, #94a3b8)',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}
          >
            Reportes de Almacén
          </div>

          {/* 9. Reporte Clientes en Almacén (con soporte de filtros por ubicación) */}
          {hasLocationFilters && (
            <button
              type="button"
              onClick={() => void handleExport('pivot_en_almacen_location')}
              disabled={isGeneratingPivot}
              style={{
                ...dropdownItemStyle,
                gap: '8px',
                opacity: isGeneratingPivot ? 0.7 : 1,
                cursor: isGeneratingPivot ? 'wait' : 'pointer'
              }}
              onMouseEnter={e => {
                if (!isGeneratingPivot) e.currentTarget.style.background = 'var(--amex-ok-bg, #f0fdf4)';
              }}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              title={`Descargar reporte de clientes solo para: ${locationTag.displayLabel}`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                {isGeneratingPivot ? (
                  <Loader2 className="w-4 h-4 text-emerald-600 animate-spin shrink-0" />
                ) : (
                  <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span
                  style={{
                    fontWeight: 700,
                    color: 'var(--amex-ok, #15803d)',
                    fontSize: '12px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isGeneratingPivot ? 'Generando...' : `Reporte Clientes · ${locationTag.displayLabel}`}
                </span>
              </div>
              <span style={{ ...badgeStyle('#dcfce7', '#15803d'), flexShrink: 0 }}>
                {enAlmacenLocationCount}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleExport('pivot_en_almacen')}
            disabled={isGeneratingPivot}
            style={{
              ...dropdownItemStyle,
              gap: '8px',
              opacity: isGeneratingPivot ? 0.7 : 1,
              cursor: isGeneratingPivot ? 'wait' : 'pointer'
            }}
            onMouseEnter={e => {
              if (!isGeneratingPivot) e.currentTarget.style.background = 'var(--amex-ok-bg, #f0fdf4)';
            }}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            title="Descargar reporte con clientes, cantidades de paquetes y lista de guías de todo el almacén"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
              {isGeneratingPivot ? (
                <Loader2 className="w-4 h-4 text-emerald-600 animate-spin shrink-0" />
              ) : (
                <Package className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span
                style={{
                  fontWeight: hasLocationFilters ? 600 : 700,
                  color: hasLocationFilters
                    ? 'var(--amex-ink-secondary, #334155)'
                    : 'var(--amex-ok, #15803d)',
                  fontSize: '12px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {isGeneratingPivot
                  ? 'Generando...'
                  : hasLocationFilters
                    ? 'Reporte Clientes (Todo el Almacén)'
                    : 'Reporte Clientes en Almacén'}
              </span>
            </div>
            <span
              style={{
                ...badgeStyle(hasLocationFilters ? '#f1f5f9' : '#dcfce7', hasLocationFilters ? '#475569' : '#15803d'),
                flexShrink: 0,
              }}
            >
              {enAlmacenCount}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

const dropdownItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '7px 10px',
  borderRadius: '6px',
  border: 'none',
  background: 'transparent',
  width: '100%',
  textAlign: 'left',
  cursor: 'pointer',
  transition: 'background 0.1s ease'
};

const badgeStyle = (bg: string, color: string): React.CSSProperties => ({
  background: bg,
  color: color,
  padding: '1px 6px',
  borderRadius: '10px',
  fontSize: '11px',
  fontWeight: 800
});
