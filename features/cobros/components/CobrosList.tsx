'use client';

import React from 'react';
import { Eye, Plus, Receipt, RefreshCw } from 'lucide-react';
import { getR2ViewUrl } from '@/lib/r2/client';
import { CobroVoucher, CobrosSubtab } from '../types';

interface CobrosListProps {
  loading: boolean;
  cobros: CobroVoucher[];
  onOpenViewer: (voucher: CobroVoucher) => void;
  onUpdateStatus: (id: string, newStatus: 'VALIDADO' | 'RECHAZADO') => void;
  setSubtab: (subtab: CobrosSubtab) => void;
}

export const CobrosList: React.FC<CobrosListProps> = ({
  loading,
  cobros,
  onOpenViewer,
  onUpdateStatus,
  setSubtab
}) => {
  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--amex-ink-muted, #64748b)' }}>
        <RefreshCw className="w-8 h-8 animate-spin text-emerald-600" style={{ margin: '0 auto 12px' }} />
        <div style={{ fontWeight: 700 }}>Cargando vouchers de pago...</div>
      </div>
    );
  }

  if (cobros.length === 0) {
    return (
      <div
        style={{
          textAlign: 'center',
          padding: '50px 20px',
          background: 'var(--amex-surface, #ffffff)',
          borderRadius: '12px',
          border: '1px dashed var(--amex-border-strong, #cbd5e1)'
        }}
      >
        <Receipt className="w-12 h-12 text-slate-300" style={{ margin: '0 auto 12px' }} />
        <h3 style={{ fontSize: '16px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>
          No se encontraron comprobantes de cobro
        </h3>
        <p style={{ fontSize: '13px', color: 'var(--amex-ink-muted, #64748b)', marginTop: '4px' }}>
          Pega cualquier imagen de WhatsApp con <strong>Ctrl + V</strong> para registrar el primer voucher.
        </p>
        <button
          className="btn btn-primary"
          onClick={() => setSubtab('nuevo')}
          style={{ marginTop: '16px', background: '#16a34a' }}
        >
          <Plus className="w-4 h-4" /> Registrar Primer Voucher
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
        gap: '16px'
      }}
    >
      {cobros.map((cobro) => {
        const isVal = cobro.estado === 'VALIDADO';
        const isYape = cobro.metodo_pago === 'YAPE';
        const isPlin = cobro.metodo_pago === 'PLIN';
        const isBcp = cobro.metodo_pago === 'BCP';

        return (
          <div
            key={cobro.id}
            style={{
              background: 'var(--amex-surface, #ffffff)',
              borderRadius: '12px',
              border: '1px solid var(--amex-border, #e2e8f0)',
              overflow: 'hidden',
              boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            {/* CABECERA DE LA TARJETA */}
            <div
              style={{
                padding: '12px 14px',
                background: isYape ? 'var(--amex-purple-bg, #fdf4ff)' : isPlin ? 'var(--amex-brand-subtle, #eff6ff)' : isBcp ? 'var(--amex-amber-bg, #fff7ed)' : 'var(--amex-canvas, #f8fafc)',
                borderBottom: '1px solid var(--amex-border, #e2e8f0)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    background: isYape ? '#701a75' : isPlin ? '#1e40af' : isBcp ? '#c2410c' : '#334155',
                    color: '#ffffff',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 900
                  }}
                >
                  {cobro.metodo_pago}
                </span>
                <span style={{ fontSize: '13px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
                  {cobro.codigo_cobro}
                </span>
              </div>

              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '3px 8px',
                  borderRadius: '9999px',
                  background: isVal ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-amber-bg, #fef3c7)',
                  color: isVal ? 'var(--amex-ok, #15803d)' : 'var(--amex-amber, #b45309)'
                }}
              >
                {isVal ? '✓ VALIDADO' : '⏳ PENDIENTE'}
              </span>
            </div>

            {/* CUERPO CON MINIATURA DEL VOUCHER Y DETALLES */}
            <div style={{ padding: '14px', display: 'flex', gap: '12px', flex: '1 1 auto' }}>
              <div
                onClick={() => onOpenViewer(cobro)}
                style={{
                  width: '100px',
                  height: '120px',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  background: '#0f172a',
                  cursor: 'pointer',
                  position: 'relative',
                  flexShrink: 0,
                  border: '1px solid var(--amex-border-strong, #cbd5e1)'
                }}
              >
                <img
                  src={getR2ViewUrl(cobro.voucher_url)}
                  alt="Voucher"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    bottom: '0',
                    insetInline: '0',
                    background: 'rgba(0,0,0,0.6)',
                    color: '#ffffff',
                    fontSize: '9.5px',
                    textAlign: 'center',
                    padding: '2px 0',
                    fontWeight: 700
                  }}
                >
                  🔍 Ver Voucher
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 auto' }}>
                <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--amex-ok, #065f46)' }}>
                  {cobro.moneda === 'PEN' ? 'S/' : '$'} {Number(cobro.monto || 0).toFixed(2)}
                </div>

                <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  {cobro.cliente_nombre}
                </div>

                {cobro.numero_operacion && (
                  <div style={{ fontSize: '11px', color: 'var(--amex-ink-secondary, #475569)' }}>
                    Op: <code style={{ fontWeight: 800, color: 'var(--amex-brand, #1e3a8a)' }}>{cobro.numero_operacion}</code>
                  </div>
                )}

                <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-faint, #94a3b8)', marginTop: 'auto' }}>
                  {new Date(cobro.creado_en).toLocaleString('es-PE')}
                </div>
              </div>
            </div>

            {/* WRS ASOCIADOS */}
            {Array.isArray(cobro.paquetes_wrs) && cobro.paquetes_wrs.length > 0 && (
              <div
                style={{
                  padding: '8px 14px',
                  background: 'var(--amex-canvas, #f8fafc)',
                  borderTop: '1px solid var(--amex-border-subtle, #f1f5f9)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '4px',
                  alignItems: 'center'
                }}
              >
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: 'var(--amex-ink-muted, #64748b)' }}>WRs:</span>
                {cobro.paquetes_wrs.map((w, idx) => (
                  <span
                    key={idx}
                    style={{
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 800,
                      color: 'var(--amex-brand, #1e40af)'
                    }}
                  >
                    {w.numeroReciboBodega}
                  </span>
                ))}
              </div>
            )}

            {/* FOOTER CON BOTONES DE VALIDACIÓN */}
            <div
              style={{
                padding: '10px 14px',
                borderTop: '1px solid var(--amex-border, #e2e8f0)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--amex-surface, #ffffff)'
              }}
            >
              <button
                className="btn"
                onClick={() => onOpenViewer(cobro)}
                style={{
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  color: 'var(--amex-ink-secondary, #334155)',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  padding: '4px 10px'
                }}
              >
                <Eye className="w-3.5 h-3.5" /> Abrir
              </button>

              {cobro.estado === 'PENDIENTE' && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    className="btn"
                    onClick={() => onUpdateStatus(cobro.id, 'RECHAZADO')}
                    style={{
                      background: 'var(--amex-danger-bg, #fef2f2)',
                      border: '1px solid var(--amex-danger-border, #fecaca)',
                      color: 'var(--amex-danger, #b91c1c)',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      padding: '4px 8px'
                    }}
                  >
                    Rechazar
                  </button>

                  <button
                    className="btn btn-primary"
                    onClick={() => onUpdateStatus(cobro.id, 'VALIDADO')}
                    style={{
                      background: '#16a34a',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      padding: '4px 10px'
                    }}
                  >
                    ✓ Validar
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
