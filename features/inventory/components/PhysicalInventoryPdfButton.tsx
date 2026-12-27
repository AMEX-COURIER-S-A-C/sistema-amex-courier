'use client';

import React, { useState, useRef, useEffect } from 'react';
import { FileText, ChevronDown, Loader2, MapPin, Layers } from 'lucide-react';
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
  const [zoneSummary, setZoneSummary] = useState<{
    totalPackages: number;
    totalWeightKg: number;
    zones: ZoneFilterOption[];
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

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

  const handleDownload = async (zoneFilter?: string, preloaded?: Paquete[] | null) => {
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

      const matchingGroups = filterGroupsByZone(
        groupActivePackagesByLocation(inWarehouse),
        zoneFilter
      );
      if (matchingGroups.length === 0) {
        await alertDialog({
          title: 'Zona sin bultos',
          message: `No se encontraron bultos activos EN ALMACÉN en la zona ${zoneFilter}.`,
          variant: 'warning',
        });
        return;
      }

      downloadPhysicalInventoryPdf(inWarehouse, { zoneFilter });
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
        setCachedLivePackages(liveInWarehouse);
        setZoneSummary(getZoneFilterOptions(liveInWarehouse));
      } catch (err) {
        console.warn('No se pudieron consultar zonas en vivo, usando vista actual:', err);
        const fallback = filterActiveInWarehousePackages(paquetes);
        setCachedLivePackages(fallback);
        setZoneSummary(getZoneFilterOptions(fallback));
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
            minWidth: '268px',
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

          {/* Encabezado de zonas puntuales */}
          <div
            style={{
              padding: '6px 12px',
              fontSize: '10px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--amex-ink-muted, #64748b)',
              background: 'var(--amex-canvas, #f8fafc)',
              borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
            }}
          >
            Solo una ubicación / anaquel
          </div>

          <div style={{ maxHeight: '270px', overflowY: 'auto', padding: '4px' }}>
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
              zoneSummary.zones.map((zone) => (
                <button
                  key={zone.key}
                  type="button"
                  onClick={() => void handleDownload(zone.key, cachedLivePackages)}
                  style={{
                    width: '100%',
                    background: zone.isRackSummary ? 'var(--amex-canvas, #f8fafc)' : 'transparent',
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
                    fontWeight: zone.isRackSummary ? 800 : 600,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--amex-surface-hover, #f1f5f9)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = zone.isRackSummary
                      ? 'var(--amex-canvas, #f8fafc)'
                      : 'transparent';
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <MapPin
                      className="w-3.5 h-3.5"
                      style={{ color: zone.isRackSummary ? 'var(--amex-danger, #be123c)' : 'var(--amex-ink-muted, #64748b)' }}
                    />
                    <span>{zone.label}</span>
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: 'var(--amex-ink-secondary, #475569)',
                      background: 'var(--amex-surface-hover, #e2e8f0)',
                      padding: '1px 7px',
                      borderRadius: '999px',
                      flexShrink: 0,
                    }}
                  >
                    {zone.count}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
