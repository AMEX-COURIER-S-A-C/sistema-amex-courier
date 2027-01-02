'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { FileText, ChevronDown, Loader2, MapPin, Layers, Check, Minus } from 'lucide-react';
import { Paquete } from '@/types';
import { alertDialog } from '@/lib/dialog';
import { soundEffects } from '@/lib/audio/soundEffects';
import { inventoryService } from '../services/inventory.service';
import {
  downloadPhysicalInventoryPdf,
  filterActiveInWarehousePackages,
  filterGroupsByZone,
  getZoneFilterOptions,
  groupActivePackagesByLocation,
  ZoneFilterOption,
} from '../utils/physicalInventoryPdf';

export interface PhysicalInventoryPdfButtonProps {
  paquetes: Paquete[];
}

export default function PhysicalInventoryPdfButton({
  paquetes,
}: PhysicalInventoryPdfButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLoadingZones, setIsLoadingZones] = useState(false);
  const [cachedLivePackages, setCachedLivePackages] = useState<Paquete[] | null>(null);
  const [selectedZones, setSelectedZones] = useState<string[]>([]);
  const [zoneSummary, setZoneSummary] = useState<{
    totalPackages: number;
    totalWeightKg: number;
    zones: ZoneFilterOption[];
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  // Zonas hoja (ubicaciones individuales sin resúmenes de anaquel)
  const leafZones = useMemo(
    () => (zoneSummary?.zones || []).filter((z) => !z.isRackSummary),
    [zoneSummary]
  );

  // Conteo exacto de paquetes en las zonas seleccionadas (sin duplicados)
  const selectedPackagesCount = useMemo(() => {
    if (selectedZones.length === 0) return 0;
    const selectedSet = new Set(selectedZones);
    return leafZones.reduce((acc, z) => (selectedSet.has(z.key) ? acc + z.count : acc), 0);
  }, [leafZones, selectedZones]);

  const getRackChildKeys = (rackKey: string): string[] => {
    const prefix = `${rackKey.toUpperCase()}-`;
    return leafZones
      .filter((z) => z.key.toUpperCase().startsWith(prefix))
      .map((z) => z.key);
  };

  const toggleZoneOption = (zone: ZoneFilterOption) => {
    if (zone.isRackSummary) {
      const childKeys = getRackChildKeys(zone.key);
      if (childKeys.length === 0) return;
      setSelectedZones((prev) => {
        const prevSet = new Set(prev);
        const allSelected = childKeys.every((k) => prevSet.has(k));
        if (allSelected) {
          return prev.filter((k) => !childKeys.includes(k));
        }
        for (const k of childKeys) prevSet.add(k);
        return Array.from(prevSet);
      });
      return;
    }

    setSelectedZones((prev) =>
      prev.includes(zone.key) ? prev.filter((k) => k !== zone.key) : [...prev, zone.key]
    );
  };

  const handleSelectAllZones = () => {
    setSelectedZones(leafZones.map((z) => z.key));
  };

  const handleClearSelectedZones = () => {
    setSelectedZones([]);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const fetchLiveInWarehouse = async (): Promise<Paquete[]> => {
    const liveActivos = await inventoryService.getPaquetesActivos();
    const source = liveActivos.length > 0 ? liveActivos : paquetes;
    return filterActiveInWarehousePackages(source);
  };

  const handleDownload = async (zoneFilters?: string[], preloaded?: Paquete[] | null) => {
    if (isGenerating) return;
    setIsOpen(false);
    setIsGenerating(true);

    try {
      const inWarehouse =
        preloaded && preloaded.length > 0 ? preloaded : await fetchLiveInWarehouse();

      if (inWarehouse.length === 0) {
        await alertDialog({
          title: 'Sin bultos en almacén',
          message:
            'No se encontraron paquetes activos con estado EN ALMACÉN para generar la hoja de inventario físico.',
          variant: 'warning',
        });
        return;
      }

      const activeFilters = zoneFilters && zoneFilters.length > 0 ? zoneFilters : undefined;
      const matchingGroups = filterGroupsByZone(
        groupActivePackagesByLocation(inWarehouse),
        activeFilters
      );
      if (matchingGroups.length === 0) {
        await alertDialog({
          title: 'Zona sin bultos',
          message: activeFilters
            ? `No se encontraron bultos activos EN ALMACÉN en: ${activeFilters.join(', ')}.`
            : 'No se encontraron bultos activos EN ALMACÉN.',
          variant: 'warning',
        });
        return;
      }

      downloadPhysicalInventoryPdf(inWarehouse, { zoneFilters: activeFilters });
      soundEffects.playSuccess();
    } catch (err) {
      console.error('Error generando PDF de inventario físico:', err);
      soundEffects.playNotFound();
      await alertDialog({
        title: 'Error al generar PDF',
        message: 'No se pudo generar la hoja PDF de inventario físico. Intenta nuevamente.',
        variant: 'danger',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleToggleMenu = async () => {
    if (isGenerating) return;
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);

    if (nextOpen) {
      setIsLoadingZones(true);
      try {
        const liveInWarehouse = await fetchLiveInWarehouse();
        const summary = getZoneFilterOptions(liveInWarehouse);
        setCachedLivePackages(liveInWarehouse);
        setZoneSummary(summary);
        const validLeafKeys = new Set(summary.zones.filter((z) => !z.isRackSummary).map((z) => z.key));
        setSelectedZones((prev) => prev.filter((k) => validLeafKeys.has(k)));
      } catch (err) {
        console.warn('No se pudieron consultar zonas en vivo, usando vista actual:', err);
        const fallback = filterActiveInWarehousePackages(paquetes);
        const summary = getZoneFilterOptions(fallback);
        setCachedLivePackages(fallback);
        setZoneSummary(summary);
        const validLeafKeys = new Set(summary.zones.filter((z) => !z.isRackSummary).map((z) => z.key));
        setSelectedZones((prev) => prev.filter((k) => validLeafKeys.has(k)));
      } finally {
        setIsLoadingZones(false);
      }
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      {/* Botón dividido: Clic izquierdo descarga todo; flecha despliega zonas puntuales */}
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          height: '33px',
          borderRadius: '8px',
          border: '1px solid var(--amex-danger-border, #fecdd3)',
          background: 'var(--amex-danger-bg, #fff1f2)',
          overflow: 'hidden',
          opacity: isGenerating ? 0.75 : 1,
          transition: 'all 0.15s ease',
        }}
      >
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={isGenerating}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--amex-danger, #be123c)',
            height: '100%',
            padding: '0 10px 0 11px',
            fontSize: '12px',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            cursor: isGenerating ? 'wait' : 'pointer',
          }}
          title="Descarga al instante el PDF A4 de todo el almacén (casilla junto a la WR, ordenado por Ubicación y Cliente)"
        >
          {isGenerating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <FileText className="w-4 h-4" />
          )}
          <span>{isGenerating ? 'Generando PDF...' : 'PDF Inventario Físico'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleMenu()}
          disabled={isGenerating}
          aria-label="Elegir zona específica para imprimir PDF de inventario físico"
          aria-expanded={isOpen}
          style={{
            background: 'transparent',
            border: 'none',
            borderLeft: '1px solid var(--amex-danger-border, #fda4af)',
            color: 'var(--amex-danger, #be123c)',
            height: '100%',
            padding: '0 7px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: isGenerating ? 'wait' : 'pointer',
          }}
          title="Elegir una zona o anaquel puntual"
        >
          <ChevronDown
            className="w-3.5 h-3.5"
            style={{
              transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.15s ease',
            }}
          />
        </button>
      </div>

      {/* Menú desplegable de zonas en vivo */}
      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            minWidth: '292px',
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border, #e2e8f0)',
            borderRadius: '10px',
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.14)',
            zIndex: 60,
            overflow: 'hidden',
          }}
        >
          {/* Opción principal: Todo el almacén */}
          <button
            type="button"
            onClick={() => void handleDownload(undefined, cachedLivePackages)}
            style={{
              width: '100%',
              background: 'var(--amex-danger-bg, #fff1f2)',
              border: 'none',
              borderBottom: '1px solid var(--amex-danger-border, #ffe4e6)',
              padding: '9px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: '12px',
                fontWeight: 800,
                color: 'var(--amex-danger, #9f1239)',
              }}
            >
              <Layers className="w-3.5 h-3.5" />
              Todo el almacén
            </span>
            {zoneSummary && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-danger, #be123c)',
                  background: 'var(--amex-danger-bg, #ffe4e6)',
                  padding: '2px 7px',
                  borderRadius: '999px',
                }}
              >
                {zoneSummary.totalPackages} bultos
              </span>
            )}
          </button>

          {/* Encabezado de selección múltiple + accesos rápidos Todas / Limpiar */}
          <div
            style={{
              padding: '6px 10px 6px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              fontSize: '10px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--amex-ink-muted, #64748b)',
              background: 'var(--amex-canvas, #f8fafc)',
              borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
            }}
          >
            <span>Seleccionar ubicaciones</span>
            {!isLoadingZones && leafZones.length > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', textTransform: 'none', letterSpacing: 0 }}>
                <button
                  type="button"
                  onClick={handleSelectAllZones}
                  disabled={selectedZones.length === leafZones.length}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    fontSize: '10.5px',
                    fontWeight: 700,
                    color:
                      selectedZones.length === leafZones.length
                        ? 'var(--amex-ink-muted, #94a3b8)'
                        : 'var(--amex-danger, #be123c)',
                    cursor: selectedZones.length === leafZones.length ? 'default' : 'pointer',
                  }}
                >
                  Todas
                </button>
                <span style={{ color: 'var(--amex-border-strong, #cbd5e1)' }}>|</span>
                <button
                  type="button"
                  onClick={handleClearSelectedZones}
                  disabled={selectedZones.length === 0}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    fontSize: '10.5px',
                    fontWeight: 700,
                    color:
                      selectedZones.length === 0
                        ? 'var(--amex-ink-muted, #94a3b8)'
                        : 'var(--amex-ink-secondary, #475569)',
                    cursor: selectedZones.length === 0 ? 'default' : 'pointer',
                  }}
                >
                  Limpiar
                </button>
              </span>
            )}
          </div>

          <div style={{ maxHeight: '260px', overflowY: 'auto', padding: '4px' }}>
            {isLoadingZones ? (
              <div
                style={{
                  padding: '14px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '7px',
                  fontSize: '12px',
                  color: 'var(--amex-ink-muted, #64748b)',
                }}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                <span>Consultando zonas activas...</span>
              </div>
            ) : !zoneSummary || zoneSummary.zones.length === 0 ? (
              <div
                style={{
                  padding: '12px',
                  fontSize: '12px',
                  color: 'var(--amex-ink-muted, #64748b)',
                  textAlign: 'center',
                }}
              >
                Sin bultos activos EN ALMACÉN
              </div>
            ) : (
              zoneSummary.zones.map((zone) => {
                const isChecked = zone.isRackSummary
                  ? (() => {
                      const children = getRackChildKeys(zone.key);
                      return children.length > 0 && children.every((k) => selectedZones.includes(k));
                    })()
                  : selectedZones.includes(zone.key);

                const isIndeterminate = zone.isRackSummary
                  ? (() => {
                      const children = getRackChildKeys(zone.key);
                      const matched = children.filter((k) => selectedZones.includes(k)).length;
                      return matched > 0 && matched < children.length;
                    })()
                  : false;

                const baseBg =
                  isChecked || isIndeterminate
                    ? 'var(--amex-danger-bg, #fff1f2)'
                    : zone.isRackSummary
                    ? 'var(--amex-canvas, #f8fafc)'
                    : 'transparent';

                return (
                  <button
                    key={zone.key}
                    type="button"
                    role="checkbox"
                    aria-checked={isIndeterminate ? 'mixed' : isChecked}
                    onClick={() => toggleZoneOption(zone)}
                    style={{
                      width: '100%',
                      background: baseBg,
                      border: 'none',
                      borderRadius: '6px',
                      padding: '7px 9px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: '12px',
                      color: 'var(--amex-ink, #0f172a)',
                      fontWeight: zone.isRackSummary || isChecked ? 800 : 600,
                      transition: 'background 0.12s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background =
                        isChecked || isIndeterminate
                          ? 'var(--amex-danger-bg, #ffe4e6)'
                          : 'var(--amex-surface-hover, #f1f5f9)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = baseBg;
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '4px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          background:
                            isChecked || isIndeterminate
                              ? 'var(--amex-danger, #be123c)'
                              : 'var(--amex-surface, #ffffff)',
                          border:
                            isChecked || isIndeterminate
                              ? '1px solid var(--amex-danger, #be123c)'
                              : '1px solid var(--amex-border-strong, #cbd5e1)',
                          color: '#ffffff',
                          transition: 'all 0.12s ease',
                        }}
                      >
                        {isChecked ? (
                          <Check className="w-3 h-3" strokeWidth={3} />
                        ) : isIndeterminate ? (
                          <Minus className="w-3 h-3" strokeWidth={3} />
                        ) : null}
                      </span>

                      <MapPin
                        className="w-3.5 h-3.5"
                        style={{
                          flexShrink: 0,
                          color:
                            zone.isRackSummary || isChecked
                              ? 'var(--amex-danger, #be123c)'
                              : 'var(--amex-ink-muted, #64748b)',
                        }}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {zone.label}
                      </span>
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: isChecked
                          ? 'var(--amex-danger, #be123c)'
                          : 'var(--amex-ink-secondary, #475569)',
                        background: isChecked
                          ? 'var(--amex-surface, #ffffff)'
                          : 'var(--amex-surface-hover, #e2e8f0)',
                        padding: '1px 7px',
                        borderRadius: '999px',
                        flexShrink: 0,
                      }}
                    >
                      {zone.count}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Botón fijo inferior para descargar 1, 2 o más ubicaciones seleccionadas */}
          <div
            style={{
              padding: '8px',
              borderTop: '1px solid var(--amex-border-subtle, #f1f5f9)',
              background: 'var(--amex-canvas, #f8fafc)',
            }}
          >
            <button
              type="button"
              disabled={selectedZones.length === 0 || isGenerating}
              onClick={() => void handleDownload(selectedZones, cachedLivePackages)}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: '7px',
                padding: '8px 10px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: 800,
                background:
                  selectedZones.length > 0
                    ? 'var(--amex-danger, #be123c)'
                    : 'var(--amex-surface-hover, #e2e8f0)',
                color:
                  selectedZones.length > 0
                    ? '#ffffff'
                    : 'var(--amex-ink-muted, #64748b)',
                cursor: selectedZones.length === 0 ? 'not-allowed' : 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                {selectedZones.length === 0
                  ? 'Selecciona 1 o más ubicaciones'
                  : `Descargar PDF (${selectedZones.length} ${selectedZones.length === 1 ? 'zona' : 'zonas'} • ${selectedPackagesCount} ${selectedPackagesCount === 1 ? 'bulto' : 'bultos'})`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
