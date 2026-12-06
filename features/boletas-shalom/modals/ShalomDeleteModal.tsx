'use client';

import React, { useEffect } from 'react';
import { Trash2, X } from 'lucide-react';
import { BoletaShalom } from '@/types';

interface ShalomDeleteModalProps {
  isOpen: boolean;
  boleta: BoletaShalom | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const ShalomDeleteModal: React.FC<ShalomDeleteModalProps> = ({
  isOpen,
  boleta,
  isDeleting,
  onClose,
  onConfirm
}) => {
  useEffect(() => {
    if (!isOpen || isDeleting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen || !boleta) return null;

  return (
    <div
      className="amex-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shalom-delete-title"
      onClick={e => {
        if (e.target === e.currentTarget && !isDeleting) onClose();
      }}
    >
      <div
        className="amex-dialog-card amex-dialog-card--danger"
        onClick={e => e.stopPropagation()}
      >
        <div className="amex-dialog-rim" aria-hidden="true" />

        <button
          type="button"
          onClick={onClose}
          disabled={isDeleting}
          className="amex-dialog-close"
          aria-label="Cerrar diálogo"
        >
          <X size={16} strokeWidth={2.2} />
        </button>

        <div className="amex-dialog-body">
          <div className="amex-dialog-icon amex-dialog-icon--danger" aria-hidden="true">
            <Trash2 size={24} strokeWidth={2.1} />
          </div>

          <h3 id="shalom-delete-title" className="amex-dialog-title">
            ¿Eliminar esta boleta?
          </h3>

          <p className="amex-dialog-message">
            Estás a punto de eliminar la boleta <strong style={{ color: '#f8fafc' }}>N° {boleta.numero_guia}</strong> de{' '}
            <strong style={{ color: '#f8fafc' }}>{boleta.destinatario_nombre}</strong> con destino a{' '}
            <strong style={{ color: '#f8fafc' }}>{boleta.destino}</strong>. Esta acción no se puede deshacer.
          </p>
        </div>

        <div className="amex-dialog-footer">
          <button
            type="button"
            className="amex-dialog-btn amex-dialog-btn--cancel"
            onClick={onClose}
            disabled={isDeleting}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="amex-dialog-btn amex-dialog-btn--danger"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            <Trash2 size={15} />
            <span>{isDeleting ? 'Eliminando...' : 'Sí, eliminar'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
