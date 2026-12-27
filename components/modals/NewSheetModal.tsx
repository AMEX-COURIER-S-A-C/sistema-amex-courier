'use client';

import React, { useState } from 'react';
import { TipoProcesoCotejo, HojaCotejo } from '@/types';
import { Plus, FileSpreadsheet } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import Modal from '@/components/ui/Modal';

interface NewSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (sheet: HojaCotejo) => void;
  operatorName?: string;
}

const PROCESOS: Array<{ id: TipoProcesoCotejo; label: string; desc: string }> = [
  {
    id: 'RECEPCION_LINCE',
    label: '🏢 Recepción Sede Lince',
    desc: 'Cotejo y pistoleo de bultos ingresando a almacén Lince'
  },
  {
    id: 'DESPACHO_RUTA',
    label: '🚚 Despacho y Reparto',
    desc: 'Verificación de paquetes para Carro AMEX o Agencias'
  },
  {
    id: 'INVENTARIO_ANAQUEL',
    label: '📦 Inventario de Anaqueles',
    desc: 'Auditoría y conteo físico en estantes (A1, A2, etc.)'
  }
];

export default function NewSheetModal({
  isOpen,
  onClose,
  onCreated,
  operatorName = 'Operador Logístico AMEX'
}: NewSheetModalProps) {
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [tipoProceso, setTipoProceso] = useState<TipoProcesoCotejo>('RECEPCION_LINCE');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) {
      setError('El título de la hoja de cotejo es obligatorio');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const { data, error: insertError } = await supabase
        .from('hojas_cotejo')
        .insert({
          titulo: titulo.trim(),
          descripcion: descripcion.trim(),
          tipo_proceso: tipoProceso,
          creado_por: operatorName
        })
        .select()
        .single();

      if (insertError) throw insertError;

      if (data) {
        onCreated({
          id: data.id,
          titulo: data.titulo,
          descripcion: data.descripcion || '',
          tipoProceso: data.tipo_proceso as TipoProcesoCotejo,
          estado: data.estado || 'ACTIVA',
          creadoPor: data.creado_por || operatorName,
          creadoEn: data.creado_en,
          actualizadoEn: data.actualizado_en
        });
        onClose();
        setTitulo('');
        setDescripcion('');
      }
    } catch (err: unknown) {
      console.error('Error creating sheet:', err);
      setError((err as Error)?.message || 'Error al crear la hoja');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Nueva Hoja de Cotejo"
      subtitle="Crea una sesión de verificación colaborativa en tiempo real"
      icon={<FileSpreadsheet size={18} />}
      maxWidth="lg"
      tone="light"
      footer={
        <>
          <button type="button" onClick={onClose} className="amex-modal-btn-secondary">
            Cancelar
          </button>
          <button
            type="submit"
            form="amex-new-sheet-form"
            disabled={isSubmitting}
            className="amex-modal-btn-success"
          >
            <Plus size={15} strokeWidth={2.5} />
            <span>{isSubmitting ? 'Creando...' : 'Crear Hoja de Cotejo'}</span>
          </button>
        </>
      }
    >
      <form
        id="amex-new-sheet-form"
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}
      >
        {error && (
          <div
            style={{
              padding: '10px 12px',
              background: 'var(--amex-danger-bg, #fef2f2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              color: 'var(--amex-danger, #b91c1c)',
              borderRadius: '10px',
              fontSize: '12.5px',
              fontWeight: 700
            }}
          >
            {error}
          </div>
        )}

        <div>
          <label
            style={{
              display: 'block',
              fontSize: '11.5px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              color: 'var(--amex-ink-secondary, #334155)',
              marginBottom: '6px'
            }}
          >
            Título de la Hoja *
          </label>
          <input
            type="text"
            required
            autoFocus
            value={titulo}
            onChange={e => setTitulo(e.target.value)}
            placeholder="Ej: Cotejo Manifiesto Vuelo 402 - Lince"
            style={{
              width: '100%',
              padding: '10px 12px',
              background: 'var(--amex-surface-subtle, #f8fafc)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: 700,
              color: 'var(--amex-ink, #0f172a)',
              outline: 'none'
            }}
          />
        </div>

        <div>
          <label
            style={{
              display: 'block',
              fontSize: '11.5px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              color: 'var(--amex-ink-secondary, #334155)',
              marginBottom: '6px'
            }}
          >
            Tipo de Proceso Logístico
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
            {PROCESOS.map(p => {
              const isSelected = tipoProceso === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTipoProceso(p.id)}
                  style={{
                    padding: '11px 12px',
                    borderRadius: '10px',
                    border: isSelected ? '1.5px solid var(--amex-brand, #2563eb)' : '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: isSelected ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-surface-subtle, #f8fafc)',
                    color: isSelected ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ink-secondary, #334155)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px'
                  }}
                >
                  <span style={{ fontSize: '12.5px', fontWeight: 800 }}>{p.label}</span>
                  <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', lineHeight: 1.35 }}>{p.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label
            style={{
              display: 'block',
              fontSize: '11.5px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              color: 'var(--amex-ink-secondary, #334155)',
              marginBottom: '6px'
            }}
          >
            Descripción / Notas Adicionales (Opcional)
          </label>
          <textarea
            rows={2}
            value={descripcion}
            onChange={e => setDescripcion(e.target.value)}
            placeholder="Ej: Sacas llegadas en turno de mañana, verificar con precintos..."
            style={{
              width: '100%',
              padding: '9px 12px',
              background: 'var(--amex-surface-subtle, #f8fafc)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              borderRadius: '10px',
              fontSize: '12.5px',
              color: 'var(--amex-ink, #0f172a)',
              outline: 'none'
            }}
          />
        </div>
      </form>
    </Modal>
  );
}
