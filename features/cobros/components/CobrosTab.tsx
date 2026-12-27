'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Users, ArrowRight } from 'lucide-react';
import { useCobrosOperaciones } from '../hooks/useCobrosOperaciones';
import { CobrosDailySheetView } from './CobrosDailySheetView';
import ArmarPlanillaTab from './ArmarPlanillaTab';
import type { CobrosTabProps, CobroVoucher, CobrosSubtab } from '../types';
import '../styles/cobros-mobile.css';

export type { CobroVoucher };
export type { CobrosTabProps, CobrosSubtab };

export default function CobrosTab({
  clientes = [],
  onNavigateToClientes360,
  filterClienteInicial,
  activeSubTab = 'diario',
  onChangeSubTab
}: CobrosTabProps) {
  const [vista, setVista] = useState<CobrosSubtab>(activeSubTab || 'diario');

  useEffect(() => {
    if (activeSubTab && activeSubTab !== vista) {
      setVista(activeSubTab);
    }
  }, [activeSubTab, vista]);

  const handleVistaChange = (nuevaVista: CobrosSubtab) => {
    setVista(nuevaVista);
    onChangeSubTab?.(nuevaVista);
  };

  // Hook de Operaciones de Cobros Diarios
  const {
    lotes,
    lotesFiltrados,
    availableFechas,
    filtros,
    setFiltros,
    cotizacionKambista,
    statsActivas,
    registrarPago,
    toggleGlobalPagoPersona,
    eliminarLotePersona,
    registrarNuevoCobroPersona,
    getTarifaCliente,
    guardarTarifaCliente
  } = useCobrosOperaciones();

  // Sincronizar filtro si se navegó desde Clientes con un cliente específico
  useEffect(() => {
    if (filterClienteInicial) {
      setFiltros((prev) => ({
        ...prev,
        busqueda: filterClienteInicial
      }));
    }
  }, [filterClienteInicial, setFiltros]);

  // Lista de nombres de clientes
  const allClientNames = useMemo(() => {
    const set = new Set<string>();
    lotes.forEach((l) => {
      if (l.clienteNombre) set.add(l.clienteNombre);
    });
    clientes.forEach((c) => {
      if (c.nombre) set.add(c.nombre);
    });
    return Array.from(set);
  }, [lotes, clientes]);

  const handleRegistrarPago = useCallback(
    (params: Parameters<typeof registrarPago>[0]) => {
      registrarPago(params);
    },
    [registrarPago]
  );

  return (
    <div className="cobros-shell amex-page-canvas">
      {/* Cabecera plana corporativa */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px 16px',
          paddingBottom: 12,
          borderBottom: '1px solid var(--amex-border, #e2e6ed)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              fontSize: 16,
              fontWeight: 700,
              color: 'var(--amex-ink, #0f172a)',
              margin: 0,
              letterSpacing: '-0.015em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>{vista === 'armar-planilla' ? 'Armar Planilla' : 'Cobros'}</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>
              {vista === 'armar-planilla' ? '04.2' : '04.1'}
            </span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            {vista === 'armar-planilla'
              ? 'Cruce de instructivo de embarque con TIB para planilla de cobros'
              : 'Control simple de cobros: pagado, parcial o no pagado en $ y S/'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="amex-segmented" role="tablist" aria-label="Submódulos de cobros">
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'diario'}
              className={`amex-segmented-btn ${vista === 'diario' ? 'is-active' : ''}`}
              onClick={() => handleVistaChange('diario')}
            >
              04.1 Cobros
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'armar-planilla'}
              className={`amex-segmented-btn ${vista === 'armar-planilla' ? 'is-active' : ''}`}
              onClick={() => handleVistaChange('armar-planilla')}
            >
              04.2 Armar Planilla
            </button>
          </div>

          {onNavigateToClientes360 && (
            <button
              type="button"
              onClick={() => onNavigateToClientes360()}
              className="amex-btn"
            >
              <Users size={13} strokeWidth={1.75} />
              <span>Clientes</span>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10 }}>
                {allClientNames.length}
              </span>
              <ArrowRight size={12} strokeWidth={1.75} style={{ color: 'var(--amex-ink-muted, #64748b)' }} />
            </button>
          )}
        </div>
      </header>



      {/* 4. VISTA PRINCIPAL DE OPERACIONES DE COBRO */}
      {vista === 'armar-planilla' ? (
        <ArmarPlanillaTab getTarifaCliente={getTarifaCliente} />
      ) : (
        <CobrosDailySheetView
          lotes={lotesFiltrados}
          availableFechas={availableFechas}
          allClientNames={allClientNames}
          clientes={clientes}
          filtros={filtros}
          setFiltros={setFiltros}
          cotizacionKambista={cotizacionKambista}
          statsActivas={statsActivas}
          onRegistrarPago={handleRegistrarPago}
          onToggleGlobalPagoPersona={toggleGlobalPagoPersona}
          onEliminarLotePersona={eliminarLotePersona}
          onGuardarNuevoCobroPersona={registrarNuevoCobroPersona}
          getTarifaCliente={getTarifaCliente}
          guardarTarifaCliente={guardarTarifaCliente}
        />
      )}
    </div>
  );
}
