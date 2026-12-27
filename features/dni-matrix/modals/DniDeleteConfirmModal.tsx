import React, { useEffect } from 'react';
import { Trash2, AlertTriangle, X } from 'lucide-react';
import { dniDb } from '@/lib/dni-matrix/db';

interface DniDeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalSlots: number;
  padNum: (num: number) => string;
  onCleared: () => void;
  showToast: (text: string, type?: 'info' | 'success' | 'error') => void;
}

export function DniDeleteConfirmModal({
  isOpen,
  onClose,
  totalSlots,
  padNum,
  onCleared,
  showToast
}: DniDeleteConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="amex-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dni-delete-title"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="amex-dialog-card amex-dialog-card--danger dni-delete-dialog"
        onClick={e => e.stopPropagation()}
      >
        <div className="amex-dialog-rim" aria-hidden="true" />

        <button
          type="button"
          onClick={onClose}
          className="amex-dialog-close"
          aria-label="Cerrar diálogo"
        >
          <X size={16} strokeWidth={2.2} />
        </button>

        <div className="amex-dialog-body">
          <div className="amex-dialog-icon amex-dialog-icon--danger" aria-hidden="true">
            <Trash2 size={24} strokeWidth={2.1} />
          </div>

          <h3 id="dni-delete-title" className="amex-dialog-title">
            ¿Borrar todos los datos del lote?
          </h3>

          <p className="amex-dialog-message">
            Esta acción eliminará de forma <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>permanente e irreversible</strong>{' '}
            todos los expedientes (#001 a #{padNum(totalSlots)}), nombres cargados y fotos de anverso y reverso guardadas en este navegador.
          </p>

          <div
            style={{
              marginTop: '16px',
              width: '100%',
              background: 'var(--amex-danger-bg, #fef2f2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              borderRadius: '8px',
              padding: '10px 12px',
              fontSize: '12px',
              color: 'var(--amex-danger, #991b1b)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              textAlign: 'left',
              lineHeight: 1.45,
              fontWeight: 500
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>Esta acción no se puede deshacer. Se reiniciará la matriz en blanco con el cupo #001.</span>
          </div>
        </div>

        <div className="amex-dialog-footer">
          <button
            type="button"
            onClick={onClose}
            className="amex-dialog-btn amex-dialog-btn--cancel"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={async () => {
              await dniDb.clearAllSlots();
              onCleared();
              showToast('Todos los datos del lote han sido eliminados correctamente', 'success');
            }}
            className="amex-dialog-btn amex-dialog-btn--danger"
          >
            <Trash2 size={15} />
            <span>Sí, borrar todo</span>
          </button>
        </div>
      </div>
    </div>
  );
}
