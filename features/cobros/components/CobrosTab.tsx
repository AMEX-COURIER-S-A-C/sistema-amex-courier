'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Users, ArrowRight } from 'lucide-react';
import { useCobrosOperaciones } from '../hooks/useCobrosOperaciones';
import { CobrosDailySheetView } from './CobrosDailySheetView';
import ArmarPlanillaTab from './ArmarPlanillaTab';
import CobrosRapidosTab from './CobrosRapidosTab';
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
          gap: '12px 16px',
          paddingBottom: 'var(--amex-space-4, 16px)',
          borderBottom: '1px solid var(--amex-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {vista === 'rapidos' && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo-amex-clean.png"
                alt="AMEX Courier"
                style={{
                  height: 32,
                  width: 'auto',
                  objectFit: 'contain',
                  display: 'block',
                  flexShrink: 0,
                }}
              />
              <span
                aria-hidden="true"
                style={{
                  width: 1,
                  height: 22,
                  background: 'var(--amex-border-strong)',
                  display: 'inline-block',
                }}
              />
            </>
          )}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <h1
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: 'var(--amex-ink)',
                margin: 0,
                letterSpacing: '-0.02em',
                lineHeight: 1.25,
              }}
            >
              {vista === 'armar-planilla'
                ? 'Armar Planilla'
                : vista === 'rapidos'
                ? 'Cobros Rápidos'
                : 'Cobros'}
            </h1>
            <span style={{ fontSize: 12.5, color: 'var(--amex-ink-muted)' }}>
              {vista === 'armar-planilla'
                ? 'Cruce de instructivo con TIB y exportación a Excel'
                : vista === 'rapidos'
                ? 'Cruce rápido de WRs y resumen para WhatsApp o Excel'
                : 'Control de cobros: pagado, parcial o no pagado en $ y S/'}
            </span>
          </div>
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
              Cobros
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'armar-planilla'}
              className={`amex-segmented-btn ${vista === 'armar-planilla' ? 'is-active' : ''}`}
              onClick={() => handleVistaChange('armar-planilla')}
            >
              Armar Planilla
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'rapidos'}
              className={`amex-segmented-btn ${vista === 'rapidos' ? 'is-active' : ''}`}
              onClick={() => handleVistaChange('rapidos')}
            >
              Cobros Rápidos
            </button>
          </div>

          {onNavigateToClientes360 && vista === 'diario' && (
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
              <ArrowRight size={12} strokeWidth={1.75} style={{ color: 'var(--amex-ink-muted)' }} />
            </button>
          )}
        </div>
      </header>



      {/* 4. VISTA PRINCIPAL DE OPERACIONES DE COBRO */}
      {vista === 'armar-planilla' ? (
        <ArmarPlanillaTab getTarifaCliente={getTarifaCliente} />
      ) : vista === 'rapidos' ? (
        <CobrosRapidosTab getTarifaCliente={getTarifaCliente} />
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
