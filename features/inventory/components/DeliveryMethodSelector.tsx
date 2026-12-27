'use client';

import React from 'react';
import { Building2, Package, Truck, Bike, AlertCircle } from 'lucide-react';
import { Paquete, TipoModalidadEntrega } from '@/types';

export const PREDEFINED_AGENCIES = [
  'Shalom',
  'Olva Courier',
  'Marvisur',
  'Flores Hermanos',
  'Cavassa'
] as const;

export const OTHER_AGENCY_VALUE = 'Otra Agencia';
export const MOTORIZADO_CARRO_VALUE = 'Motorizado o Carro';

export function isMotorizadoOCarro(value?: string | null): boolean {
  const norm = (value || '').trim().toLowerCase();
  return norm === 'motorizado o carro' || norm === 'motorizado';
}

export function normalizeTipoEntrega(value?: string | null): TipoModalidadEntrega | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (isMotorizadoOCarro(trimmed)) return MOTORIZADO_CARRO_VALUE;
  return trimmed as TipoModalidadEntrega;
}

export type DeliveryMethodValue = TipoModalidadEntrega | '';

export interface DeliverySelectionState {
  modalidad: DeliveryMethodValue;
  agencia: string;
  otraAgencia: string;
  motorizadoDetalle: string;
}

const VALID_MODALIDADES: ReadonlySet<string> = new Set([
  'Presencial',
  'Agencia',
  'Domicilio',
  MOTORIZADO_CARRO_VALUE
]);

export function createEmptyDeliverySelection(): DeliverySelectionState {
  return {
    modalidad: '',
    agencia: '',
    otraAgencia: '',
    motorizadoDetalle: ''
  };
}

/**
 * Inicializa la selección de modalidad de entrega desde un paquete existente.
 * Solo prellena valores cuando el paquete YA está entregado y cuenta con datos guardados;
 * en cualquier otro caso devuelve una selección completamente vacía (nada preseleccionado).
 */
export function createDeliverySelectionFromPackage(pkg?: Partial<Paquete> | null): DeliverySelectionState {
  if (!pkg || pkg.estadoAmex !== 'entregado') {
    return createEmptyDeliverySelection();
  }

  const savedTipo = normalizeTipoEntrega(pkg.tipoEntrega);
  if (!savedTipo || !VALID_MODALIDADES.has(savedTipo)) {
    return createEmptyDeliverySelection();
  }

  if (savedTipo === 'Agencia') {
    const det = (pkg.detalleEntrega || '').trim();
    if (!det) {
      return {
        modalidad: 'Agencia',
        agencia: '',
        otraAgencia: '',
        motorizadoDetalle: ''
      };
    }
    if ((PREDEFINED_AGENCIES as readonly string[]).includes(det)) {
      return {
        modalidad: 'Agencia',
        agencia: det,
        otraAgencia: '',
        motorizadoDetalle: ''
      };
    }
    return {
      modalidad: 'Agencia',
      agencia: OTHER_AGENCY_VALUE,
      otraAgencia: det,
      motorizadoDetalle: ''
    };
  }

  if (savedTipo === MOTORIZADO_CARRO_VALUE) {
    return {
      modalidad: MOTORIZADO_CARRO_VALUE,
      agencia: '',
      otraAgencia: '',
      motorizadoDetalle: pkg.detalleEntrega || ''
    };
  }

  return {
    modalidad: savedTipo as TipoModalidadEntrega,
    agencia: '',
    otraAgencia: '',
    motorizadoDetalle: ''
  };
}

export function getDeliveryValidationError(selection: DeliverySelectionState): string | null {
  if (!selection.modalidad) {
    return 'Selecciona la modalidad de entrega para continuar.';
  }
  if (selection.modalidad === 'Agencia') {
    if (!selection.agencia) {
      return 'Selecciona una agencia de transporte para continuar.';
    }
    if (selection.agencia === OTHER_AGENCY_VALUE && !selection.otraAgencia.trim()) {
      return 'Escribe el nombre de la agencia para continuar.';
    }
  }
  return null;
}

export function resolveDeliveryPayload(
  selection: DeliverySelectionState
): { tipoEntrega: TipoModalidadEntrega; detalleEntrega?: string } | null {
  if (getDeliveryValidationError(selection) !== null) {
    return null;
  }

  const tipoEntrega = normalizeTipoEntrega(selection.modalidad) as TipoModalidadEntrega;
  let detalleEntrega: string | undefined = undefined;

  if (tipoEntrega === 'Agencia') {
    detalleEntrega =
      selection.agencia === OTHER_AGENCY_VALUE
        ? selection.otraAgencia.trim()
        : selection.agencia;
  } else if (tipoEntrega === MOTORIZADO_CARRO_VALUE) {
    detalleEntrega = selection.motorizadoDetalle.trim() || undefined;
  }

  return { tipoEntrega, detalleEntrega };
}

export interface DeliveryMethodSelectorProps {
  value: DeliverySelectionState;
  onChange: (next: DeliverySelectionState) => void;
  disabled?: boolean;
  label?: string;
  subtitle?: string;
  boxed?: boolean;
}

export default function DeliveryMethodSelector({
  value,
  onChange,
  disabled = false,
  label = '🚚 Modalidad de Entrega',
  subtitle,
  boxed = true
}: DeliveryMethodSelectorProps) {
  const handleSelectModalidad = (nextModalidad: TipoModalidadEntrega) => {
    if (disabled || value.modalidad === nextModalidad) return;
    // Al cambiar de modalidad, siempre limpiamos los campos dependientes para evitar arrastre de valores previos
    onChange({
      modalidad: nextModalidad,
      agencia: '',
      otraAgencia: '',
      motorizadoDetalle: ''
    });
  };

  const handleSelectAgencia = (nextAgencia: string) => {
    if (disabled) return;
    onChange({
      ...value,
      agencia: nextAgencia,
      otraAgencia: nextAgencia === OTHER_AGENCY_VALUE ? value.otraAgencia : ''
    });
  };

  const containerStyle: React.CSSProperties = boxed
    ? {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        background: 'var(--amex-canvas, #f8fafc)',
        border: '1px solid var(--amex-border-strong, #cbd5e1)',
        borderRadius: '10px',
        padding: '12px 14px'
      }
    : {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px'
      };

  const cards: Array<{
    key: TipoModalidadEntrega;
    title: string;
    description: string;
    activeBorder: string;
    activeBg: string;
    activeText: string;
    icon: (isActive: boolean) => React.ReactNode;
  }> = [
    {
      key: 'Presencial',
      title: 'Presencial',
      description: 'Retiro en mostrador Lince',
      activeBorder: '2px solid #2563eb',
      activeBg: 'var(--amex-brand-subtle, #eff6ff)',
      activeText: '#1d4ed8',
      icon: (isActive) => (
        <Building2 className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
      )
    },
    {
      key: 'Agencia',
      title: 'Agencia',
      description: 'Shalom / Olva / Provincias',
      activeBorder: '2px solid #d97706',
      activeBg: 'var(--amex-amber-bg, #fffbeb)',
      activeText: '#b45309',
      icon: (isActive) => (
        <Package className={`w-4 h-4 ${isActive ? 'text-amber-600' : 'text-slate-500'}`} />
      )
    },
    {
      key: 'Domicilio',
      title: 'A Domicilio',
      description: 'Móvil / Carro AMEX',
      activeBorder: '2px solid #16a34a',
      activeBg: 'var(--amex-ok-bg, #f0fdf4)',
      activeText: '#15803d',
      icon: (isActive) => (
        <Truck className={`w-4 h-4 ${isActive ? 'text-emerald-600' : 'text-slate-500'}`} />
      )
    },
    {
      key: MOTORIZADO_CARRO_VALUE,
      title: 'Motorizado o Carro',
      description: 'Contratado por el cliente',
      activeBorder: '2px solid #7e22ce',
      activeBg: 'var(--amex-purple-bg, #faf5ff)',
      activeText: '#7e22ce',
      icon: (isActive) => (
        <Bike className={`w-4 h-4 ${isActive ? 'text-purple-600' : 'text-slate-500'}`} />
      )
    }
  ];

  return (
    <div style={containerStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12.5px',
            fontWeight: 800,
            color: 'var(--amex-ink, #1e293b)',
            margin: 0
          }}
        >
          <span>{label}</span>
          <span style={{ color: '#ef4444' }}>*</span>
        </label>
        {subtitle && (
          <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 600 }}>
            {subtitle}
          </span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
        {cards.map((card) => {
          const isActive = value.modalidad === card.key;
          return (
            <button
              key={card.key}
              type="button"
              disabled={disabled}
              aria-pressed={isActive}
              onClick={() => handleSelectModalidad(card.key)}
              style={{
                textAlign: 'left',
                border: isActive ? card.activeBorder : '1px solid var(--amex-border-strong, #cbd5e1)',
                background: isActive ? card.activeBg : 'var(--amex-surface, #ffffff)',
                borderRadius: '9px',
                padding: '10px 12px',
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.65 : 1,
                transition: 'all 0.15s ease',
                userSelect: 'none'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                {card.icon(isActive)}
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: '12.5px',
                    color: isActive ? card.activeText : 'var(--amex-ink-secondary, #334155)'
                  }}
                >
                  {card.title}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', lineHeight: 1.25 }}>
                {card.description}
              </div>
            </button>
          );
        })}
      </div>

      {/* Sub-formulario cuando es Agencia */}
      {value.modalidad === 'Agencia' && (
        <div
          style={{
            background: 'var(--amex-amber-bg, #fffbeb)',
            border: '1px solid var(--amex-amber-border, #fde68a)',
            borderRadius: '9px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}
        >
          <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-amber, #92400e)', margin: 0 }}>
            Agencia de Transporte <span style={{ color: '#ef4444' }}>*</span>
          </label>
          <select
            value={value.agencia}
            disabled={disabled}
            onChange={(e) => handleSelectAgencia(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: '6px',
              border: value.agencia ? '1px solid #f59e0b' : '1.5px dashed #d97706',
              fontSize: '12.5px',
              fontWeight: value.agencia ? 700 : 600,
              background: 'var(--amex-surface, #ffffff)',
              color: value.agencia ? 'var(--amex-amber, #78350f)' : 'var(--amex-ink-faint, #94a3b8)',
              cursor: disabled ? 'not-allowed' : 'pointer'
            }}
          >
            <option value="">— Selecciona una agencia —</option>
            <option value="Shalom">Shalom (Agencia Oficial)</option>
            <option value="Olva Courier">Olva Courier</option>
            <option value="Marvisur">Marvisur</option>
            <option value="Flores Hermanos">Flores Hermanos</option>
            <option value="Cavassa">Cavassa</option>
            <option value={OTHER_AGENCY_VALUE}>Otra Agencia (Escribir nombre)</option>
          </select>

          {value.agencia === OTHER_AGENCY_VALUE && (
            <input
              type="text"
              placeholder="Escribe el nombre de la agencia (ej. Cruz del Sur, Móvil Bus...)"
              value={value.otraAgencia}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, otraAgencia: e.target.value })}
              autoFocus
              required
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: '6px',
                border: '1px solid #d97706',
                fontSize: '12px',
                background: 'var(--amex-surface, #ffffff)'
              }}
            />
          )}
        </div>
      )}

      {/* Sub-formulario cuando es Motorizado o Carro */}
      {isMotorizadoOCarro(value.modalidad) && (
        <div
          style={{
            background: 'var(--amex-purple-bg, #faf5ff)',
            border: '1px solid var(--amex-purple-border, #e9d5ff)',
            borderRadius: '9px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--amex-purple, #6b21a8)', fontWeight: 700 }}>
            <AlertCircle className="w-4 h-4 text-purple-600 flex-shrink-0" />
            <span>Servicio de motorizado o carro contratado y pagado por el cliente (no por AMEX).</span>
          </div>

          <label style={{ fontSize: '12px', fontWeight: 800, color: '#581c87', margin: 0 }}>
            Datos del Motorizado, Carro o App (Opcional):
          </label>
          <input
            type="text"
            placeholder="Ej: Rappi / Uber / InDrive / Particular Placa 4512-AB"
            value={value.motorizadoDetalle}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, motorizadoDetalle: e.target.value })}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: '6px',
              border: '1px solid #a855f7',
              fontSize: '12px',
              background: 'var(--amex-surface, #ffffff)'
            }}
          />
        </div>
      )}
    </div>
  );
}
