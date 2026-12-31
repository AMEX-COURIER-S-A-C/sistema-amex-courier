'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Edit3 } from 'lucide-react';
import { EstanteriaPosicion } from '@/types';
import {
  isLevelLessPisoValue,
  sanitizeLocationCode,
  WAREHOUSE_ZONE_CATEGORIES,
} from '@/lib/validations/locations';

export interface EditPositionModalProps {
  editingPosition: EstanteriaPosicion | null;
  setEditingPosition: React.Dispatch<React.SetStateAction<EstanteriaPosicion | null>>;
  onSave: (e: React.FormEvent) => Promise<void> | void;
}

export default function EditPositionModal({
  editingPosition,
  setEditingPosition,
  onSave,
}: EditPositionModalProps) {
  const [originalCode, setOriginalCode] = useState<string>('');

  useEffect(() => {
    if (editingPosition?.id) {
      setOriginalCode(editingPosition.codigoPosicion);
    } else {
      setOriginalCode('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPosition?.id]);

  if (!editingPosition) return null;

  const isFlat = isLevelLessPisoValue(editingPosition.nivelPiso);
  const estanteNorm = sanitizeLocationCode(editingPosition.codigoEstante);
  const pisoNorm = isFlat ? 'N/A' : sanitizeLocationCode(editingPosition.nivelPiso) || 'P1';
  const nextCodePreview = isFlat ? estanteNorm : `${estanteNorm}-${pisoNorm}`;
  const codeChanged = Boolean(originalCode && nextCodePreview && nextCodePreview !== originalCode);
  const hasCategoryOption = WAREHOUSE_ZONE_CATEGORIES.some((c) => c.value === editingPosition.zonaTipo);

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: '480px' }}>
        <div className="modal-header">
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--amex-brand, #2563eb)' }}>
            <Edit3 className="w-5 h-5" /> Editar Ubicación: {originalCode || editingPosition.codigoPosicion}
          </span>
          <button
            type="button"
            onClick={() => setEditingPosition(null)}
            aria-label="Cerrar"
            style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--amex-ink-muted, #64748b)' }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={onSave} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="wms-modal-grid-2">
            <div className="form-group">
              <label>{isFlat ? 'Código de Zona' : 'Código de Anaquel'}</label>
              <input
                type="text"
                value={editingPosition.codigoEstante}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setEditingPosition({
                    ...editingPosition,
                    codigoEstante: val,
                    codigoPosicion: isFlat ? sanitizeLocationCode(val) : `${sanitizeLocationCode(val)}-${pisoNorm}`,
                  });
                }}
                className="form-control"
                style={{ fontWeight: 800, fontFamily: 'monospace' }}
                required
              />
            </div>

            <div className="form-group">
              <label>Nivel / Piso</label>
              <input
                type="text"
                value={isFlat ? 'Sin piso (Zona Directa)' : editingPosition.nivelPiso}
                disabled={isFlat}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setEditingPosition({
                    ...editingPosition,
                    nivelPiso: val,
                    codigoPosicion: `${estanteNorm}-${sanitizeLocationCode(val) || 'P1'}`,
                  });
                }}
                className="form-control"
                style={{ fontWeight: 800, fontFamily: 'monospace' }}
              />
            </div>
          </div>

          {codeChanged && (
            <div
              style={{
                background: 'var(--amex-amber-bg, #fffbeb)',
                border: '1px solid var(--amex-amber-border, #fcd34d)',
                borderRadius: '8px',
                padding: '10px 12px',
                fontSize: '12px',
                color: 'var(--amex-amber, #92400e)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Renombrar de <strong>{originalCode}</strong> a <strong>{nextCodePreview}</strong> actualizará automáticamente todos los paquetes activos ubicados ahí con registro en Kardex.
              </span>
            </div>
          )}

          <div className="form-group">
            <label>Categoría</label>
            <select
              value={editingPosition.zonaTipo}
              onChange={(e) => setEditingPosition({ ...editingPosition, zonaTipo: e.target.value })}
              className="form-control"
            >
              {!hasCategoryOption && editingPosition.zonaTipo && (
                <option value={editingPosition.zonaTipo}>{editingPosition.zonaTipo}</option>
              )}
              {WAREHOUSE_ZONE_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>Descripción / Nombre Visible</label>
            <input
              type="text"
              value={editingPosition.descripcion || ''}
              onChange={(e) => setEditingPosition({ ...editingPosition, descripcion: e.target.value })}
              className="form-control"
              placeholder="Ej: Pasadizo Zona 3"
            />
          </div>

          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <button type="button" onClick={() => setEditingPosition(null)} className="btn btn-secondary">
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" style={{ fontWeight: 800 }}>
              ✓ Guardar Cambios
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
