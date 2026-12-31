'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Cliente } from '@/types';
import { PackagePlus, Barcode, MapPin, Check, AlertCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import {
  isValidWr,
  getWrValidationError,
  smartFormatWr,
  cleanWr,
  WR_LENGTH
} from '@/lib/validations/wr';
import { parseWarehouseLocation, resolveLocationWithCatalog } from '@/lib/validations/locations';
import { useWarehouseLocations } from '@/lib/warehouse/useWarehouseLocations';

export interface NewPkgFormData {
  numeroReciboBodega: string;
  tracking: string;
  tipoEmpaque: string;
  nombreConsignatario: string;
  descripcion: string;
  pesoKg: string;
  ubicacionActual: string;
  anaquel?: string;
  piso?: string;
  posicionEstante?: string;
}

interface NewPackageModalProps {
  form: NewPkgFormData;
  clientes?: Cliente[];
  onChange: (form: NewPkgFormData) => void;
  onSave: (e: React.FormEvent) => void;
  onClose: () => void;
  isWarehouseMode?: boolean;
}

const FALLBACK_UBICACIONES_RAPIDAS = [
  { code: 'OFI', label: 'Oficina (OFI)', group: 'Especial' },
  { code: 'DSP-Z1', label: 'Despacho Z1', group: 'Despacho' },
  { code: 'DSP-Z2', label: 'Despacho Z2', group: 'Despacho' },
  { code: 'PAS-Z1', label: 'Pasadizo Z1', group: 'Pasadizo' },
  { code: 'PAS-Z2', label: 'Pasadizo Z2', group: 'Pasadizo' },
  { code: 'A1-P1', label: 'Anaquel 1 · Piso 1', group: 'A1' },
  { code: 'A1-P2', label: 'Anaquel 1 · Piso 2', group: 'A1' },
  { code: 'A1-P3', label: 'Anaquel 1 · Piso 3', group: 'A1' },
  { code: 'A1-P4', label: 'Anaquel 1 · Piso 4', group: 'A1' },
  { code: 'A2-P1', label: 'Anaquel 2 · Piso 1', group: 'A2' },
  { code: 'A2-P2', label: 'Anaquel 2 · Piso 2', group: 'A2' },
  { code: 'A2-P3', label: 'Anaquel 2 · Piso 3', group: 'A2' },
  { code: 'A2-P4', label: 'Anaquel 2 · Piso 4', group: 'A2' }
];

export default function NewPackageModal({
  form,
  onChange,
  onSave,
  onClose
}: NewPackageModalProps) {
  const { positions: catalogPositions, catalog, directZones, rackGroups } = useWarehouseLocations();
  const [validationError, setValidationError] = useState<string | null>(null);
  const wrInputRef = useRef<HTMLInputElement>(null);

  const quickLocations = useMemo(() => {
    if (catalogPositions.length === 0) {
      return FALLBACK_UBICACIONES_RAPIDAS;
    }
    const items: Array<{ code: string; label: string; group: string }> = [];
    for (const z of directZones) {
      items.push({
        code: z.codigoPosicion,
        label: z.descripcion ? `${z.descripcion} (${z.codigoPosicion})` : z.codigoPosicion,
        group: z.zonaTipo,
      });
    }
    for (const rack of rackGroups) {
      for (const pos of rack.positions) {
        items.push({
          code: pos.codigoPosicion,
          label: `Anaquel ${rack.shelfCode} · ${pos.nivelPiso}`,
          group: rack.shelfCode,
        });
      }
    }
    return items;
  }, [catalogPositions.length, directZones, rackGroups]);

  const currentWrClean = cleanWr(form.numeroReciboBodega);
  const isWrValid = isValidWr(currentWrClean);
  const wrLength = currentWrClean.length;

  const currentUbicacion =
    form.posicionEstante !== undefined
      ? form.posicionEstante
      : form.anaquel && form.piso
        ? `${form.anaquel}-${form.piso}`
        : 'OFI';

  useEffect(() => {
    const timer = setTimeout(() => {
      wrInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, []);

  const setField = (key: keyof NewPkgFormData, value: string) => {
    if (validationError) setValidationError(null);
    onChange({ ...form, [key]: value });
  };

  const handleSelectUbicacion = (code: string) => {
    const parsed = parseWarehouseLocation(code, catalog);
    onChange({
      ...form,
      posicionEstante: parsed.posicionEstante,
      anaquel: parsed.anaquel,
      piso: parsed.piso || '',
      ubicacionActual: 'AmexLince'
    });
    if (validationError) setValidationError(null);
  };

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();

      const formattedWr = smartFormatWr(form.numeroReciboBodega);
      const wrError = getWrValidationError(formattedWr);
      if (wrError) {
        setValidationError(wrError);
        wrInputRef.current?.focus();
        return;
      }

      if (catalogPositions.length > 0) {
        const resolved = resolveLocationWithCatalog(currentUbicacion, catalog);
        if (!resolved.isValid) {
          setValidationError(
            `La ubicación "${currentUbicacion}" no está registrada en el catálogo de almacén. Elige una zona/anaquel válido.`
          );
          return;
        }
      }

      const clean = cleanWr(formattedWr);
      const parsed = parseWarehouseLocation(currentUbicacion, catalog);
      onChange({
        ...form,
        numeroReciboBodega: clean,
        posicionEstante: parsed.posicionEstante,
        anaquel: parsed.anaquel,
        piso: parsed.piso || '',
        ubicacionActual: form.ubicacionActual || 'AmexLince',
        nombreConsignatario: form.nombreConsignatario || '',
        tipoEmpaque: form.tipoEmpaque || '',
        pesoKg: form.pesoKg || ''
      });

      setValidationError(null);
      onSave(e);
    },
    [catalog, catalogPositions.length, currentUbicacion, form, onChange, onSave]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit(e as unknown as React.FormEvent);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSubmit]);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Ingreso de Paquete WR"
      subtitle="Almacén Central Lince · Slotting WMS"
      icon={<PackagePlus size={19} />}
      maxWidth="md"
      tone="light"
      footer={
        <>
          <button type="button" onClick={onClose} className="amex-modal-btn-secondary">
            Cancelar
          </button>
          <button
            type="submit"
            form="amex-new-pkg-form"
            disabled={!isWrValid}
            className="amex-modal-btn-primary"
          >
            <Check size={15} strokeWidth={2.6} />
            <span>Registrar Ingreso</span>
          </button>
        </>
      }
    >
      <form
        id="amex-new-pkg-form"
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        {validationError && (
          <div
            style={{
              padding: '10px 12px',
              background: 'var(--amex-danger-bg, #fef2f2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: 'var(--amex-danger, #b91c1c)',
              fontSize: '12.5px',
              fontWeight: 700
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{validationError}</span>
          </div>
        )}

        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <label
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: 'var(--amex-ink, #1e293b)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Barcode size={15} color="#2563eb" />
              Guía WR # (Recibo de Bodega)
            </label>

            <span
              style={{
                fontSize: '11px',
                fontFamily: "'JetBrains Mono', monospace",
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '6px',
                background: isWrValid ? 'var(--amex-ok-bg, #dcfce7)' : wrLength > 0 ? 'var(--amex-danger-bg, #fee2e2)' : 'var(--amex-surface-subtle, #f1f5f9)',
                color: isWrValid ? 'var(--amex-ok, #15803d)' : wrLength > 0 ? 'var(--amex-danger, #b91c1c)' : 'var(--amex-ink-muted, #64748b)',
                border: isWrValid
                  ? '1px solid #bbf7d0'
                  : wrLength > 0
                    ? '1px solid #fecaca'
                    : '1px solid #e2e8f0'
              }}
            >
              {isWrValid ? '✓ 11 caracteres (Válido)' : `${wrLength}/11 caracteres`}
            </span>
          </div>

          <input
            ref={wrInputRef}
            type="text"
            maxLength={WR_LENGTH}
            value={form.numeroReciboBodega}
            onChange={e => setField('numeroReciboBodega', e.target.value.toUpperCase())}
            onBlur={() => {
              if (form.numeroReciboBodega) {
                const formatted = smartFormatWr(form.numeroReciboBodega);
                if (formatted !== form.numeroReciboBodega) {
                  setField('numeroReciboBodega', formatted);
                }
              }
            }}
            placeholder="Ej: WR000474478"
            style={{
              width: '100%',
              padding: '11px 14px',
              fontSize: '15px',
              fontWeight: 800,
              fontFamily: "'JetBrains Mono', monospace",
              letterSpacing: '0.04em',
              color: 'var(--amex-ink, #0f172a)',
              background: 'var(--amex-canvas, #f8fafc)',
              border: validationError
                ? '1.5px solid #ef4444'
                : isWrValid
                  ? '1.5px solid #22c55e'
                  : '1.5px solid #cbd5e1',
              borderRadius: '10px',
              outline: 'none',
              textTransform: 'uppercase'
            }}
          />
          <p style={{ fontSize: '11.5px', color: isWrValid ? '#16a34a' : 'var(--amex-ink-muted, #64748b)', margin: '6px 0 0 2px' }}>
            {isWrValid
              ? 'Código WR verificado con formato reglamentario de 11 caracteres.'
              : 'Debe iniciar con WR y tener exactamente 11 caracteres (ej. WR000474478).'}
          </p>
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <label
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: 'var(--amex-ink, #1e293b)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <MapPin size={15} color="#4f46e5" />
              Ubicación / Posición en Almacén
            </label>
            <span
              style={{
                fontSize: '11px',
                fontFamily: "'JetBrains Mono', monospace",
                fontWeight: 800,
                color: 'var(--amex-brand, #4338ca)',
                background: 'var(--amex-brand-subtle, #e0e7ff)',
                padding: '2px 8px',
                borderRadius: '6px'
              }}
            >
              {currentUbicacion || 'OFI'}
            </span>
          </div>

          <input
            type="text"
            value={form.posicionEstante ?? currentUbicacion}
            onChange={e => setField('posicionEstante', e.target.value.toUpperCase())}
            placeholder="Ej: OFI, DSP-Z2, PAS-Z1, A1-P1..."
            style={{
              width: '100%',
              padding: '9px 12px',
              fontSize: '13px',
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              color: 'var(--amex-ink, #1e293b)',
              background: 'var(--amex-canvas, #f8fafc)',
              border: '1.5px solid var(--amex-border-strong, #cbd5e1)',
              borderRadius: '10px',
              outline: 'none',
              textTransform: 'uppercase',
              marginBottom: '10px'
            }}
            onBlur={e => {
              if (e.target.value.trim()) {
                handleSelectUbicacion(e.target.value.trim().toUpperCase());
              } else {
                handleSelectUbicacion('OFI');
              }
            }}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {quickLocations.map(ubi => {
              const isSelected = currentUbicacion === ubi.code;
              return (
                <button
                  key={ubi.code}
                  type="button"
                  onClick={() => handleSelectUbicacion(ubi.code)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    fontFamily: "'JetBrains Mono', monospace",
                    cursor: 'pointer',
                    border: isSelected ? '1.5px solid #4f46e5' : '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: isSelected ? 'var(--amex-brand-subtle, #eef2ff)' : 'var(--amex-surface, #ffffff)',
                    color: isSelected ? '#3730a3' : 'var(--amex-ink-secondary, #475569)'
                  }}
                  title={ubi.label}
                >
                  {ubi.code}
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}
