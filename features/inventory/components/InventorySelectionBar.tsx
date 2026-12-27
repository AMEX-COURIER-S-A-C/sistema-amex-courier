'use client';

import React from 'react';
import { ArrowRightLeft, Truck, Trash2, X, Camera, Check, Loader2 } from 'lucide-react';

export interface InventorySelectionBarProps {
  selectedCount: number;
  onOpenTransferModal: () => void;
  onOpenBatchStatusModal: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
  onCopyImage?: () => void;
  copyStatus?: 'idle' | 'copying' | 'copied';
}

export default function InventorySelectionBar({
  selectedCount,
  onOpenTransferModal,
  onOpenBatchStatusModal,
  onBatchDelete,
  onClearSelection,
  onCopyImage,
  copyStatus = 'idle'
}: InventorySelectionBarProps) {
  if (selectedCount === 0) return null;

  return (
    <div
      className="inv-floating-bar"
      style={{
        position: 'fixed',
        bottom: 20,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 50,
        background: '#0f172a',
        color: '#ffffff',
        borderRadius: 8,
        padding: '8px 12px',
        boxShadow: '0 12px 28px -6px rgba(15, 23, 42, 0.35)',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        border: '1px solid #334155',
        flexWrap: 'wrap',
        maxWidth: 'calc(100vw - 24px)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingRight: 10, borderRight: '1px solid #334155' }}>
        <span className="amex-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#ffffff' }}>
          {selectedCount}
        </span>
        <span style={{ fontSize: 12, color: 'var(--amex-ink-faint, #94a3b8)' }}>seleccionados</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {onCopyImage && (
          <button
            type="button"
            onClick={onCopyImage}
            disabled={copyStatus === 'copying'}
            style={{
              height: 28,
              background: copyStatus === 'copied' ? '#15803d' : '#1e293b',
              border: '1px solid #334155',
              color: '#f8fafc',
              borderRadius: 5,
              padding: '0 10px',
              fontSize: 12,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: copyStatus === 'copying' ? 'wait' : 'pointer',
            }}
            title="Copiar tabla de paquetes seleccionados como imagen para WhatsApp"
          >
            {copyStatus === 'copying' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : copyStatus === 'copied' ? (
              <Check size={13} />
            ) : (
              <Camera size={13} />
            )}
            <span>
              {copyStatus === 'copying'
                ? 'Generando...'
                : copyStatus === 'copied'
                ? 'Copiado'
                : 'Imagen WhatsApp'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenBatchStatusModal}
          style={{
            height: 28,
            background: '#1e40af',
            border: '1px solid #1e40af',
            color: '#ffffff',
            borderRadius: 5,
            padding: '0 10px',
            fontSize: 12,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
          }}
        >
          <Truck size={13} />
          <span>Estado AMEX</span>
        </button>

        <button
          type="button"
          onClick={onOpenTransferModal}
          style={{
            height: 28,
            background: '#1e293b',
            border: '1px solid #334155',
            color: '#f8fafc',
            borderRadius: 5,
            padding: '0 10px',
            fontSize: 12,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
          }}
        >
          <ArrowRightLeft size={13} />
          <span>Reubicar</span>
        </button>

        <button
          type="button"
          onClick={onBatchDelete}
          style={{
            height: 28,
            background: '#991b1b',
            border: '1px solid #b91c1c',
            color: '#ffffff',
            borderRadius: 5,
            padding: '0 10px',
            fontSize: 12,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
          }}
          title="Enviar a papelera (Soft Delete)"
        >
          <Trash2 size={13} />
          <span>Papelera</span>
        </button>
      </div>

      <button
        type="button"
        onClick={onClearSelection}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--amex-ink-faint, #94a3b8)',
          borderRadius: 4,
          padding: 4,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
        }}
        title="Desmarcar todos"
        aria-label="Desmarcar todos"
      >
        <X size={14} />
      </button>
    </div>
  );
}
