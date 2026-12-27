'use client';

import React, { useState, useMemo } from 'react';
import {
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  Package,
  Trash2,
  Plus,
  X,
  ChevronDown,
  ChevronUp,
  User,
} from 'lucide-react';
import {
  ClienteCobroLote,
  CotizacionKambista,
  FiltrosCobrosLote,
  MetodoPagoCobro,
  ResumenCliente360,
  CobroVoucher,
  VoucherCobroItem,
} from '../types';
import { CobroPaymentModal, type EstadoPagoModal } from './CobroPaymentModal';
import { RegistrarCobroDiarioModal } from './RegistrarCobroDiarioModal';
import type { Cliente, Paquete } from '@/types';
import { confirmDialog } from '@/lib/dialog';

interface CobrosDailySheetViewProps {
  lotes: ClienteCobroLote[];
  availableFechas: string[];
  allClientNames: string[];
  clientes?: Cliente[];
  filtros: FiltrosCobrosLote;
  setFiltros: React.Dispatch<React.SetStateAction<FiltrosCobrosLote>>;
  cotizacionKambista: CotizacionKambista;
  statsActivas: {
    totalClientes: number;
    totalCorporativos: number;
    clientesPagados?: number;
    clientesParciales?: number;
    clientesPendientes?: number;
    totalWrs: number;
    wrsEntregados: number;
    wrsEnAlmacen: number;
    totalUsd: number;
    pagadoUsd: number;
    pagadoPenReal?: number;
    pendienteUsd: number;
    totalPen: number;
    pagadoPen: number;
    pendientePen: number;
    porcentajeCobrado: number;
  };
  paquetes?: Paquete[];
  onRefreshKambista?: () => Promise<unknown>;
  onUpdateCotizacionManual?: (compra: number, venta: number) => void;
  onRegistrarPago: (params: {
    loteId: string;
    estadoPago: EstadoPagoModal;
    wrIdsSeleccionados: string[];
    moneda: 'USD' | 'PEN';
    montoTotalPagado: number;
    metodoPago?: MetodoPagoCobro;
    notas?: string;
    voucherItem?: VoucherCobroItem;
  }) => void;
  onRegistrarEntrega?: (params: unknown) => void;
  onToggleGlobalPagoPersona: (loteId: string) => void;
  onToggleGlobalEntregaPersona?: (loteId: string) => void;
  onEliminarLotePersona: (loteId: string) => void;
  onGuardarNuevoCobroPersona: (params: {
    fechaLote?: string;
    clienteNombre: string;
    esCorporativo?: boolean;
    observaciones?: string;
    itemsWR: Array<{
      wr: string;
      pesoKg: number;
      precioUsd: number;
      cajaNumero?: string;
      consignatarioNombre?: string;
      notas?: string;
    }>;
    estadoInicialPago?: 'PAGADO' | 'FALTA';
    estadoInicialEntrega?: 'EN_ALMACEN' | 'ENTREGADO';
  }) => void;
  getResumenCliente360?: (clienteNombre: string, paquetes?: Paquete[]) => ResumenCliente360 | null;
  onOpenVoucherViewer?: (voucher: CobroVoucher) => void;
  onNavigateToClientes360?: (clienteNombre?: string) => void;
  getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
  guardarTarifaCliente?: (clienteNombre: string, tarifa: number) => void;
}

const ESTADO_FILTERS: Array<{ id: FiltrosCobrosLote['estadoPago']; label: string }> = [
  { id: 'TODOS', label: 'Todos' },
  { id: 'FALTA', label: 'No pagado' },
  { id: 'PARCIAL', label: 'Parcial' },
  { id: 'PAGADO', label: 'Pagado' },
];

export const CobrosDailySheetView: React.FC<CobrosDailySheetViewProps> = ({
  lotes,
  availableFechas,
  allClientNames,
  clientes = [],
  filtros,
  setFiltros,
  cotizacionKambista,
  statsActivas,
  onRegistrarPago,
  onEliminarLotePersona,
  onGuardarNuevoCobroPersona,
  getTarifaCliente,
  guardarTarifaCliente,
}) => {
  const [selectedLoteForPago, setSelectedLoteForPago] = useState<ClienteCobroLote | null>(null);
  const [isNuevoCobroOpen, setIsNuevoCobroOpen] = useState(false);
  const [expandedWrs, setExpandedWrs] = useState<Record<string, boolean>>({});

  const toggleExpandWr = (loteId: string) => {
    setExpandedWrs((prev) => ({ ...prev, [loteId]: !prev[loteId] }));
  };

  const isAllWrsExpanded = useMemo(() => {
    if (lotes.length === 0) return false;
    return lotes.every((l) => Boolean(expandedWrs[l.id]));
  }, [lotes, expandedWrs]);

  const toggleAllWrs = () => {
    if (isAllWrsExpanded) {
      setExpandedWrs({});
    } else {
      const next: Record<string, boolean> = {};
      lotes.forEach((l) => {
        next[l.id] = true;
      });
      setExpandedWrs(next);
    }
  };

  const cobradoPen = statsActivas.pagadoPenReal ?? 0;
  const cobradoUsd = statsActivas.pagadoUsd ?? 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%', minWidth: 0 }}>
      {/* 1. TIRA DE 3 KPIS PLANOS (Facturado · Cobrado en $ y S/ separados · Pendiente) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e6ed)',
          borderRadius: 8,
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderRight: '1px solid var(--amex-border, #e2e6ed)' }}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: 'var(--amex-ink-muted, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Facturado
          </div>
          <div className="amex-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--amex-ink, #0f172a)', marginTop: 4 }}>
            ${statsActivas.totalUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>
            {statsActivas.totalClientes} {statsActivas.totalClientes === 1 ? 'cliente' : 'clientes'} · {statsActivas.totalWrs} WRs
          </div>
        </div>

        <div style={{ padding: '14px 18px', borderRight: '1px solid var(--amex-border, #e2e6ed)' }}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: 'var(--amex-ok, #15803d)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Cobrado
          </div>
          <div
            className="amex-mono"
            style={{
              display: 'flex',
              alignItems: 'baseline',
              flexWrap: 'wrap',
              gap: '4px 12px',
              marginTop: 4,
            }}
          >
            <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--amex-ok, #15803d)' }}>
              ${cobradoUsd.toFixed(2)}
            </span>
            <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--amex-brand, #1e40af)' }}>
              S/ {cobradoPen.toFixed(2)}
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>
            Dólares y Soles por separado (sin conversión)
          </div>
        </div>

        <div style={{ padding: '14px 18px' }}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: statsActivas.pendienteUsd > 0 ? 'var(--amex-amber, #b45309)' : 'var(--amex-ink-muted, #64748b)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Pendiente
          </div>
          <div
            className="amex-mono"
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: statsActivas.pendienteUsd > 0 ? 'var(--amex-amber, #b45309)' : 'var(--amex-ink, #0f172a)',
              marginTop: 4,
            }}
          >
            ${statsActivas.pendienteUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>
            {(statsActivas.clientesPendientes ?? 0) + (statsActivas.clientesParciales ?? 0)} pendientes / parciales
          </div>
        </div>
      </div>

      {/* 2. BARRA LIMPIA: BUSCADOR + FILTRO DE ESTADO + BOTÓN NUEVO COBRO */}
      <div
        className="amex-card"
        style={{
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--amex-ink-muted, #64748b)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder="Buscar cliente, WR o nota..."
            value={filtros.busqueda}
            onChange={(e) => setFiltros((prev) => ({ ...prev, busqueda: e.target.value }))}
            style={{
              width: '100%',
              height: 35,
              padding: filtros.busqueda ? '0 32px 0 34px' : '0 12px 0 34px',
              borderRadius: 6,
              border: '1px solid var(--amex-border-strong, #cbd2df)',
              background: 'var(--amex-surface, #ffffff)',
              fontSize: 13,
              color: 'var(--amex-ink, #0f172a)',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
          {filtros.busqueda && (
            <button
              type="button"
              onClick={() => setFiltros((prev) => ({ ...prev, busqueda: '' }))}
              aria-label="Limpiar búsqueda"
              style={{
                position: 'absolute',
                right: 7,
                top: '50%',
                transform: 'translateY(-50%)',
                border: 'none',
                background: 'transparent',
                color: 'var(--amex-ink-muted, #64748b)',
                cursor: 'pointer',
                display: 'inline-flex',
                padding: 4,
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="amex-segmented" role="tablist" aria-label="Filtrar por estado de pago">
            {ESTADO_FILTERS.map((f) => {
              const active = (filtros.estadoPago || 'TODOS') === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFiltros((prev) => ({ ...prev, estadoPago: f.id }))}
                  className={`amex-segmented-btn ${active ? 'is-active' : ''}`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsNuevoCobroOpen(true)}
            className="amex-btn amex-btn--primary"
          >
            <Plus size={14} strokeWidth={2.2} />
            <span>Nuevo cobro</span>
          </button>
        </div>
      </div>

      {/* 3. TABLA LIMPIA DE 7 COLUMNAS */}
      <div className="amex-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto', width: '100%' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: 780 }}>
            <thead>
              <tr style={{ background: 'var(--amex-canvas, #f8fafc)', borderBottom: '1px solid var(--amex-border, #e2e6ed)' }}>
                <th style={{ padding: '10px 12px', width: 42, textAlign: 'center', fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)' }}>
                  #
                </th>
                <th style={{ padding: '10px 14px', minWidth: 180, fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Cliente
                </th>
                <th style={{ padding: '10px 14px', minWidth: 220, fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span>WRs</span>
                    {lotes.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleAllWrs}
                        style={{
                          fontSize: 10.5,
                          fontWeight: 600,
                          padding: '2px 7px',
                          borderRadius: 5,
                          border: '1px solid var(--amex-border-strong, #cbd2df)',
                          background: 'var(--amex-surface, #ffffff)',
                          color: 'var(--amex-ink-secondary, #475569)',
                          cursor: 'pointer',
                          textTransform: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                        }}
                      >
                        {isAllWrsExpanded ? (
                          <>
                            <ChevronUp size={11} />
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown size={11} />
                            <span>Ver todos</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </th>
                <th style={{ padding: '10px 12px', width: 92, textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Peso
                </th>
                <th style={{ padding: '10px 12px', width: 105, textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total ($)
                </th>
                <th style={{ padding: '10px 14px', minWidth: 195, textAlign: 'center', fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Estado y Pago
                </th>
                <th style={{ padding: '10px 14px', width: 135, textAlign: 'center', fontSize: 11, fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              {lotes.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '44px 16px', textAlign: 'center', color: 'var(--amex-ink-muted, #64748b)' }}>
                    <User size={30} style={{ color: 'var(--amex-ink-faint, #94a3b8)', margin: '0 auto 8px auto', display: 'block' }} />
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--amex-ink, #0f172a)' }}>
                      No hay cobros registrados
                    </div>
                    <p style={{ fontSize: 12.5, color: 'var(--amex-ink-muted, #64748b)', margin: '4px 0 0 0' }}>
                      Usa el botón &quot;Nuevo cobro&quot; para registrar un cliente y sus WRs.
                    </p>
                  </td>
                </tr>
              ) : (
                lotes.map((lote, idx) => {
                  const isPaid = lote.estadoGlobalPago === 'PAGADO';
                  const isPartial = lote.estadoGlobalPago === 'PARCIAL';
                  const isWrExpanded = Boolean(expandedWrs[lote.id]);

                  const montoMostrado =
                    lote.montoPagado !== undefined && lote.montoPagado > 0
                      ? lote.montoPagado
                      : lote.monedaPago === 'PEN'
                      ? lote.totalPagadoPen || 0
                      : lote.totalPagadoUsd || 0;
                  const simboloMoneda = lote.monedaPago === 'PEN' ? 'S/' : '$';

                  return (
                    <tr
                      key={lote.id}
                      style={{
                        borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                        background: isPaid ? 'var(--amex-surface, #ffffff)' : isPartial ? 'var(--amex-brand-subtle, #f8faff)' : 'var(--amex-amber-bg, #fffdf5)',
                      }}
                    >
                      <td className="amex-mono" style={{ padding: '11px 12px', textAlign: 'center', fontSize: 11.5, color: 'var(--amex-ink-faint, #94a3b8)' }}>
                        {idx + 1}
                      </td>

                      <td style={{ padding: '11px 14px' }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--amex-ink, #0f172a)' }}>
                          {lote.clienteNombre}
                        </div>
                        {lote.observacionesLote && (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--amex-ink-muted, #64748b)',
                              marginTop: 2,
                              maxWidth: 260,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={lote.observacionesLote}
                          >
                            {lote.observacionesLote}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '11px 14px' }}>
                        {!isWrExpanded ? (
                          <button
                            type="button"
                            onClick={() => toggleExpandWr(lote.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--amex-border-strong, #cbd2df)',
                              background: 'var(--amex-surface, #ffffff)',
                              color: 'var(--amex-ink-secondary, #334155)',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Package size={13} style={{ color: 'var(--amex-brand, #1e40af)' }} />
                            <span className="amex-mono">
                              {lote.itemsWR.length} {lote.itemsWR.length === 1 ? 'WR' : 'WRs'}
                            </span>
                            <ChevronDown size={12} style={{ color: 'var(--amex-ink-muted, #64748b)' }} />
                          </button>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => toggleExpandWr(lote.id)}
                              style={{
                                alignSelf: 'flex-start',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '2px 8px',
                                borderRadius: 6,
                                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                                background: 'var(--amex-brand-subtle, #eff6ff)',
                                color: 'var(--amex-brand, #1e40af)',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Ocultar ({lote.itemsWR.length})</span>
                              <ChevronUp size={11} />
                            </button>

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                              {lote.itemsWR.map((wr) => (
                                <span
                                  key={wr.id}
                                  className="amex-mono"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    padding: '2px 7px',
                                    borderRadius: 5,
                                    fontSize: 11,
                                    fontWeight: 600,
                                    border: wr.estadoPago === 'PAGADO' ? '1px solid var(--amex-ok-border, #86efac)' : '1px solid var(--amex-amber-border, #fcd34d)',
                                    background: wr.estadoPago === 'PAGADO' ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-amber-bg, #fffbeb)',
                                    color: wr.estadoPago === 'PAGADO' ? 'var(--amex-ok, #14532d)' : 'var(--amex-amber, #78350f)',
                                  }}
                                >
                                  <span>{wr.wr}</span>
                                  <span>·</span>
                                  <span>${wr.precioUsd.toFixed(2)}</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="amex-mono" style={{ padding: '11px 12px', textAlign: 'right', fontSize: 12.5, color: 'var(--amex-ink-secondary, #334155)' }}>
                        {lote.totalPesoKg.toFixed(2)} kg
                      </td>

                      <td className="amex-mono" style={{ padding: '11px 12px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                        ${lote.totalPrecioUsd.toFixed(2)}
                      </td>

                      <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedLoteForPago(lote)}
                          title="Clic para cambiar estado, moneda o monto"
                          style={{
                            width: '100%',
                            padding: '6px 10px',
                            borderRadius: 6,
                            cursor: 'pointer',
                            fontSize: 11.5,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            border: isPaid
                              ? '1px solid #86efac'
                              : isPartial
                              ? '1px solid #93c5fd'
                              : '1px solid #fcd34d',
                            background: isPaid ? 'var(--amex-ok-bg, #dcfce7)' : isPartial ? 'var(--amex-brand-subtle, #dbeafe)' : 'var(--amex-amber-bg, #fef3c7)',
                            color: isPaid ? 'var(--amex-ok, #14532d)' : isPartial ? 'var(--amex-brand, #1e3a8a)' : 'var(--amex-amber, #78350f)',
                          }}
                        >
                          {isPaid ? (
                            <>
                              <CheckCircle2 size={13} />
                              <span>Pagado</span>
                              {montoMostrado > 0 && (
                                <span className="amex-mono">
                                  ({simboloMoneda} {montoMostrado.toFixed(2)})
                                </span>
                              )}
                            </>
                          ) : isPartial ? (
                            <>
                              <Clock size={13} />
                              <span>Parcial</span>
                              {montoMostrado > 0 && (
                                <span className="amex-mono">
                                  ({simboloMoneda} {montoMostrado.toFixed(2)})
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              <AlertCircle size={13} />
                              <span>No pagado</span>
                            </>
                          )}
                        </button>
                      </td>

                      <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => setSelectedLoteForPago(lote)}
                            className="amex-btn"
                            style={{ height: 28, padding: '0 10px', fontSize: 11.5, fontWeight: 600 }}
                          >
                            {isPaid ? 'Editar' : 'Cobrar'}
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: 'Eliminar cobro',
                                message: `¿Deseas eliminar el registro de cobro de "${lote.clienteNombre}"?`,
                                confirmText: 'Eliminar',
                                cancelText: 'Cancelar',
                                variant: 'danger',
                              });
                              if (ok) onEliminarLotePersona(lote.id);
                            }}
                            title="Eliminar registro"
                            aria-label={`Eliminar cobro de ${lote.clienteNombre}`}
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 6,
                              border: '1px solid var(--amex-danger-border, #fecaca)',
                              background: 'var(--amex-surface, #ffffff)',
                              color: 'var(--amex-danger, #b91c1c)',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal ultra-simple de registro de pago */}
      <CobroPaymentModal
        isOpen={Boolean(selectedLoteForPago)}
        onClose={() => setSelectedLoteForPago(null)}
        lote={selectedLoteForPago}
        onConfirmPago={onRegistrarPago}
      />

      {/* Modal para agregar nuevo cobro a persona */}
      <RegistrarCobroDiarioModal
        isOpen={isNuevoCobroOpen}
        onClose={() => setIsNuevoCobroOpen(false)}
        availableFechas={availableFechas}
        allClientNames={allClientNames}
        clientes={clientes}
        cotizacionKambista={cotizacionKambista}
        getTarifaCliente={getTarifaCliente}
        guardarTarifaCliente={guardarTarifaCliente}
        onGuardarCobro={onGuardarNuevoCobroPersona}
      />
    </div>
  );
};
