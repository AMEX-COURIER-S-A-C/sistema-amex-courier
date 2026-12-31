'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ShieldCheck, Box, Sliders, Warehouse, RefreshCw, Layers } from 'lucide-react';
import { Paquete, EstanteriaPosicion, AlmacenSede } from '@/types';
import { inventoryService } from '@/features/inventory/services/inventory.service';
import { useWarehouseLocationManager } from '@/features/inventory/hooks/useWarehouseLocationManager';
import GestorAlmacenView from '@/features/inventory/components/GestorAlmacenView';
import ShelfPositionModal from '@/features/inventory/modals/ShelfPositionModal';
import EditPositionModal from '@/features/inventory/modals/EditPositionModal';
import { supabase } from '@/lib/supabase/client';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import { subscribeModuleResync } from '@/lib/sync/dataSyncBus';
import { useModuleBackgroundSync } from '@/lib/sync/useModuleBackgroundSync';
import '../styles/configuracion-mobile.css';

export interface ConfiguracionTabProps {
  paquetes?: Paquete[];
  currentUser?: {
    nombre: string;
    email: string;
    rol: string;
    isAdmin?: boolean;
  } | null;
  onNavigateTab?: (tabId: string) => void;
}

export default function ConfiguracionTab({
  paquetes = [],
  currentUser,
  onNavigateTab
}: ConfiguracionTabProps) {
  const [activeSection, setActiveSection] = useState<'almacen' | 'parametros'>('almacen');
  const [posicionesList, setPosicionesList] = useState<EstanteriaPosicion[]>([]);
  const [sedesList, setSedesList] = useState<AlmacenSede[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  useModuleBackgroundSync(isLoading && posicionesList.length > 0);

  const realtimeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Carga de datos de infraestructura (soporta refresco silencioso sin parpadeo)
  const fetchInfraData = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [pos, sed] = await Promise.all([
        inventoryService.getPosiciones(),
        inventoryService.getSedes()
      ]);
      setPosicionesList(pos);
      setSedesList(sed);
    } catch (err) {
      console.error('Error fetching configuracion almacén:', err);
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  const locationManager = useWarehouseLocationManager({
    posicionesList,
    setPosicionesList,
    sedesList,
    operatorName: currentUser?.nombre || currentUser?.email || 'Administrador WMS',
  });

  useMobileOverlayLock(Boolean(locationManager.isNewPositionModalOpen || locationManager.editingPosition));

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchInfraData(false);
      }
    });

    // Suscripción Realtime a estanterías con debounce de 400ms para evitar ráfagas/parpadeo
    const channel = supabase
      .channel('configuracion_posiciones_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'estanterias_posiciones' },
        () => {
          if (realtimeDebounceRef.current) {
            clearTimeout(realtimeDebounceRef.current);
          }
          realtimeDebounceRef.current = setTimeout(() => {
            if (!cancelled) {
              void fetchInfraData(true);
            }
          }, 400);
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      if (realtimeDebounceRef.current) {
        clearTimeout(realtimeDebounceRef.current);
      }
      supabase.removeChannel(channel);
    };
  }, [fetchInfraData]);

  // Re-sincronización silenciosa tras recuperación de foco/red/Realtime
  useEffect(() => {
    return subscribeModuleResync(() => {
      void fetchInfraData(true);
    });
  }, [fetchInfraData]);

  return (
    <div className="configuracion-shell amex-page-canvas">
      {/* Cabecera plana corporativa */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingBottom: 12,
          borderBottom: '1px solid var(--amex-border, #e2e6ed)',
          flexWrap: 'wrap',
          gap: '10px 16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.015em',
              color: 'var(--amex-ink, #0f172a)',
              margin: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>Configuración General</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>18</span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            Ubicaciones, zonas de almacén WMS y parámetros del sistema
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="amex-status-tag amex-status-tag--amber">
            <ShieldCheck size={12} strokeWidth={1.75} />
            <span>Solo administrador</span>
          </span>

          <button
            type="button"
            onClick={() => void fetchInfraData(false)}
            disabled={isLoading}
            className="amex-btn"
          >
            <RefreshCw size={13} strokeWidth={1.75} className={isLoading ? 'animate-spin' : ''} />
            <span>Sincronizar</span>
          </button>
        </div>
      </header>

      {/* Subpestañas del Módulo de Configuración */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setActiveSection('almacen')}
          style={{
            background: activeSection === 'almacen' ? '#2563eb' : 'var(--amex-surface, #ffffff)',
            color: activeSection === 'almacen' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
            border: activeSection === 'almacen' ? '1px solid #1d4ed8' : '1px solid var(--amex-border-strong, #cbd5e1)',
            fontWeight: 800,
            fontSize: '12.5px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            height: '36px',
            padding: '0 16px',
            borderRadius: '8px',
            cursor: 'pointer',
            boxShadow: activeSection === 'almacen' ? '0 2px 6px rgba(37,99,235,0.25)' : 'none'
          }}
        >
          <Warehouse className="w-4 h-4" />
          <span>1. Anaqueles y Zonas WMS</span>
          <span
            style={{
              background: activeSection === 'almacen' ? 'rgba(255,255,255,0.25)' : 'var(--amex-surface-subtle, #f1f5f9)',
              color: activeSection === 'almacen' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
              fontSize: '11px',
              padding: '1px 7px',
              borderRadius: '999px',
              fontWeight: 800
            }}
          >
            {posicionesList.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('parametros')}
          style={{
            background: activeSection === 'parametros' ? '#0f766e' : 'var(--amex-surface, #ffffff)',
            color: activeSection === 'parametros' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
            border: activeSection === 'parametros' ? '1px solid #115e59' : '1px solid var(--amex-border-strong, #cbd5e1)',
            fontWeight: 800,
            fontSize: '12.5px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            height: '36px',
            padding: '0 16px',
            borderRadius: '8px',
            cursor: 'pointer',
            boxShadow: activeSection === 'parametros' ? '0 2px 6px rgba(15,118,110,0.25)' : 'none'
          }}
        >
          <Sliders className="w-4 h-4" />
          <span>2. Parámetros & Políticas del Sistema</span>
        </button>
      </div>

      {/* SECCIÓN 1: Gestión de Ubicaciones WMS */}
      {activeSection === 'almacen' && (
        <GestorAlmacenView
          posicionesList={posicionesList}
          paquetes={paquetes}
          onOpenCreateModal={() => locationManager.openCreateModal('batch')}
          onAddFloorToShelf={locationManager.handleAddFloorToShelf}
          onEditPosition={pos => locationManager.setEditingPosition(pos)}
          onFilterShelf={() => {
            if (onNavigateTab) {
              onNavigateTab('mm-lince');
            }
          }}
          onDeletePosition={locationManager.handleDeletePosition}
          addingFloorShelf={locationManager.addingFloorShelf}
          deletingPositionId={locationManager.deletingPositionId}
        />
      )}

      {/* SECCIÓN 2: Parámetros y Políticas Globales */}
      {activeSection === 'parametros' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '16px' }}>
          {/* Card: Reglas de Guía WR */}
          <div
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <span style={{ background: 'var(--amex-brand-subtle, #dbeafe)', color: 'var(--amex-brand, #1d4ed8)', padding: '8px', borderRadius: '8px', display: 'flex' }}>
                <Box className="w-5 h-5" />
              </span>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  Reglas de Guías WR (Warehouse Receipt)
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>Validación estricta de 11 caracteres</span>
              </div>
            </div>
            <p style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', lineHeight: 1.5, margin: 0 }}>
              Todas las guías deben cumplir con el estándar de <strong>exactamente 11 caracteres</strong> alfanuméricos y comenzar con el prefijo <code>WR</code> (ej. <code>WR000474478</code>).
            </p>
            <div style={{ marginTop: '14px', padding: '10px 12px', background: 'var(--amex-canvas, #f8fafc)', borderRadius: '8px', border: '1px solid var(--amex-border, #e2e8f0)', fontSize: '12px', color: 'var(--amex-ink-secondary, #334155)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Longitud Exacta:</span>
                <span style={{ fontWeight: 800, color: 'var(--amex-brand, #2563eb)' }}>11 caracteres</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Prefijo Requerido:</span>
                <span style={{ fontWeight: 800, color: '#16a34a' }}>WR / Wr / wr</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700 }}>Alcance:</span>
                <span style={{ fontWeight: 700 }}>Todo el sistema AMEX</span>
              </div>
            </div>
          </div>

          {/* Card: Infraestructura de Almacén */}
          <div
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <span style={{ background: 'var(--amex-amber-bg, #fef3c7)', color: 'var(--amex-amber, #b45309)', padding: '8px', borderRadius: '8px', display: 'flex' }}>
                <Warehouse className="w-5 h-5" />
              </span>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  Sede Central & Zonas de Almacén
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>Infraestructura de custodia Lince</span>
              </div>
            </div>
            <p style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', lineHeight: 1.5, margin: 0 }}>
              Almacén principal ubicado en Lima (Lince). Los paquetes se organizan en anaqueles con pisos y zonas directas configurables dinámicamente, sin límites fijos de bultos ni peso.
            </p>
            <div style={{ marginTop: '14px', padding: '10px 12px', background: 'var(--amex-canvas, #f8fafc)', borderRadius: '8px', border: '1px solid var(--amex-border, #e2e8f0)', fontSize: '12px', color: 'var(--amex-ink-secondary, #334155)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Sede Activa:</span>
                <span style={{ fontWeight: 800, color: 'var(--amex-brand, #2563eb)' }}>Lince (Lima, Perú)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Zonas Definidas:</span>
                <span style={{ fontWeight: 700 }}>Almacenaje, Recepción, Despacho, Oficina</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700 }}>Posiciones Activas:</span>
                <span style={{ fontWeight: 800, color: '#16a34a' }}>{posicionesList.length} posiciones</span>
              </div>
            </div>
          </div>

          {/* Card: Rótulos Térmicos */}
          <div
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <span style={{ background: 'var(--amex-ok-bg, #dcfce7)', color: 'var(--amex-ok, #15803d)', padding: '8px', borderRadius: '8px', display: 'flex' }}>
                <Layers className="w-5 h-5" />
              </span>
              <div>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  Formatos de Impresión Térmica
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>Rótulos de paquete y agencias</span>
              </div>
            </div>
            <p style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', lineHeight: 1.5, margin: 0 }}>
              El sistema genera automáticamente etiquetas optimizadas para impresoras térmicas comerciales (Xprinter, Zebra, etc.) con códigos de barras Code128.
            </p>
            <div style={{ marginTop: '14px', padding: '10px 12px', background: 'var(--amex-canvas, #f8fafc)', borderRadius: '8px', border: '1px solid var(--amex-border, #e2e8f0)', fontSize: '12px', color: 'var(--amex-ink-secondary, #334155)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Medida Estándar:</span>
                <span style={{ fontWeight: 800, color: 'var(--amex-brand, #2563eb)' }}>4 x 6 pulgadas (100 x 150 mm)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700 }}>Código de Barras:</span>
                <span style={{ fontWeight: 700 }}>Code128 Alta Densidad</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700 }}>Modo Rápido:</span>
                <span style={{ fontWeight: 800, color: '#16a34a' }}>Impresión en 1-clic</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Crear Ubicación (Anaquel con Pisos o Zona Directa) */}
      <ShelfPositionModal
        isOpen={locationManager.isNewPositionModalOpen}
        onClose={() => locationManager.setIsNewPositionModalOpen(false)}
        newPositionMode={locationManager.newPositionMode}
        setNewPositionMode={locationManager.setNewPositionMode}
        batchShelfData={locationManager.batchShelfData}
        setBatchShelfData={locationManager.setBatchShelfData}
        directZoneData={locationManager.directZoneData}
        setDirectZoneData={locationManager.setDirectZoneData}
        onCreateBatchShelf={locationManager.handleCreateBatchShelf}
        onCreateDirectZone={locationManager.handleCreateDirectZone}
        isSubmitting={locationManager.isSubmitting}
        errorMessage={locationManager.formError}
        onClearError={locationManager.clearFormError}
      />

      {/* Modal para Editar Posición */}
      <EditPositionModal
        editingPosition={locationManager.editingPosition}
        setEditingPosition={locationManager.setEditingPosition}
        onSave={locationManager.handleUpdatePosition}
        isSubmitting={locationManager.isSubmitting}
        errorMessage={locationManager.formError}
        onClearError={locationManager.clearFormError}
      />
    </div>
  );
}
