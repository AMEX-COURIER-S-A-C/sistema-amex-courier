'use client';

import React from 'react';
import { UserPlus, User, Phone, MapPin, Check, CreditCard, Mail } from 'lucide-react';
import Modal from '@/components/ui/Modal';

export interface NewClientFormData {
  nombre: string;
  apellido: string;
  documentoIdentidad: string;
  telefono: string;
  email: string;
  departamento: string;
  provincia: string;
  distrito: string;
  direccionEntrega: string;
}

interface NewClientModalProps {
  form: NewClientFormData;
  onChange: (form: NewClientFormData) => void;
  onSave: (e: React.FormEvent) => void;
  onClose: () => void;
}

const DEPARTAMENTOS = [
  'LIMA',
  'CALLAO',
  'AREQUIPA',
  'LA LIBERTAD',
  'PIURA',
  'CUSCO',
  'LAMBAYEQUE',
  'JUNIN',
  'HUANUCO',
  'SAN MARTIN'
];

const LABEL_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '5px',
  fontSize: '11.5px',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
  color: 'var(--amex-ink-secondary, #334155)',
  marginBottom: '6px'
};

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  background: 'var(--amex-surface-subtle, #f8fafc)',
  border: '1px solid var(--amex-border-strong, #cbd5e1)',
  borderRadius: '10px',
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--amex-ink, #0f172a)',
  outline: 'none'
};

export default function NewClientModal({ form, onChange, onSave, onClose }: NewClientModalProps) {
  const set = (key: keyof NewClientFormData, value: string) => onChange({ ...form, [key]: value });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Registrar Cliente en Directorio"
      subtitle="Registra datos oficiales para asignación en cobros y paquetes"
      icon={<UserPlus size={19} />}
      maxWidth="lg"
      tone="light"
      footer={
        <>
          <button type="button" onClick={onClose} className="amex-modal-btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="amex-new-client-form" className="amex-modal-btn-primary">
            <Check size={15} strokeWidth={2.6} />
            <span>Registrar Cliente</span>
          </button>
        </>
      }
    >
      <form
        id="amex-new-client-form"
        onSubmit={onSave}
        style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          <div>
            <label style={LABEL_STYLE}>
              <User size={13} color="#2563eb" />
              Nombre(s) / Razón Social *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={form.nombre}
              onChange={e => set('nombre', e.target.value)}
              placeholder="Ej: María"
              style={INPUT_STYLE}
            />
          </div>

          <div>
            <label style={LABEL_STYLE}>
              <User size={13} color="#64748b" />
              Apellido(s)
            </label>
            <input
              type="text"
              value={form.apellido}
              onChange={e => set('apellido', e.target.value)}
              placeholder="Ej: Torres Pérez"
              style={INPUT_STYLE}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          <div>
            <label style={LABEL_STYLE}>
              <CreditCard size={13} color="#64748b" />
              DNI / RUC Fiscal *
            </label>
            <input
              type="text"
              required
              value={form.documentoIdentidad}
              onChange={e => set('documentoIdentidad', e.target.value)}
              placeholder="DNI de 8 dígitos o RUC"
              style={{ ...INPUT_STYLE, fontFamily: "'JetBrains Mono', monospace", fontWeight: 700 }}
            />
          </div>

          <div>
            <label style={LABEL_STYLE}>
              <Phone size={13} color="#64748b" />
              Teléfono / WhatsApp *
            </label>
            <input
              type="tel"
              required
              value={form.telefono}
              onChange={e => set('telefono', e.target.value)}
              placeholder="Ej: +51 987 654 321"
              style={{ ...INPUT_STYLE, fontFamily: "'JetBrains Mono', monospace" }}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          <div>
            <label style={LABEL_STYLE}>Región / Departamento</label>
            <select
              value={form.departamento}
              onChange={e => set('departamento', e.target.value)}
              style={INPUT_STYLE}
            >
              {DEPARTAMENTOS.map(dep => (
                <option key={dep} value={dep}>
                  {dep}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={LABEL_STYLE}>
              <Mail size={13} color="#64748b" />
              Email (Opcional)
            </label>
            <input
              type="email"
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="ejemplo@correo.com"
              style={INPUT_STYLE}
            />
          </div>
        </div>

        <div>
          <label style={LABEL_STYLE}>
            <MapPin size={13} color="#64748b" />
            Dirección de Entrega en Perú (Opcional)
          </label>
          <input
            type="text"
            value={form.direccionEntrega}
            onChange={e => set('direccionEntrega', e.target.value)}
            placeholder="Av. Principal 123, Dpto 401, Miraflores"
            style={INPUT_STYLE}
          />
        </div>
      </form>
    </Modal>
  );
}
