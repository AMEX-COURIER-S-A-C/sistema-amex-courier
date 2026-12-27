import React from 'react';
import { SlidersHorizontal, X, Layers, AlertTriangle, Trash2, HardDrive, Download, Upload, Ruler, Volume2, VolumeX } from 'lucide-react';
import { DniPrintSize } from '@/lib/dni-matrix/docx-exporter';
import { dniDb, DniLocalStorageStats } from '@/lib/dni-matrix/db';

interface DniConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalSlots: number;
  setTotalSlots: (val: number) => void;
  printSize: DniPrintSize;
  setPrintSize: (val: DniPrintSize) => void;
  soundEnabled: boolean;
  setSoundEnabled: (val: boolean) => void;
  loadedCount: number;
  onExportLocalBackup: () => void;
  onImportLocalBackup: (file: File) => Promise<boolean>;
  onOpenDeleteConfirm: () => void;
  showToast: (text: string, type?: 'info' | 'success' | 'error') => void;
}

function formatMB(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes)) return null;
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? `${Math.max(0.1, mb).toFixed(1)} MB` : `${mb.toFixed(1)} MB`;
}

export function DniConfigModal({
  isOpen,
  onClose,
  totalSlots,
  setTotalSlots,
  printSize,
  setPrintSize,
  soundEnabled,
  setSoundEnabled,
  loadedCount,
  onExportLocalBackup,
  onImportLocalBackup,
  onOpenDeleteConfirm,
  showToast
}: DniConfigModalProps) {
  const [storageStats, setStorageStats] = React.useState<DniLocalStorageStats | null>(null);
  const [isImporting, setIsImporting] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void dniDb.getStorageStats().then((stats) => {
      if (active) setStorageStats(stats);
    });
    return () => {
      active = false;
    };
  }, [isOpen, loadedCount]);

  if (!isOpen) return null;

  const usageLabel = formatMB(storageStats?.usageBytes ?? null);

  return (
    <div
      className="dni-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Configuración de Lote y Cupos"
    >
      <div className="dni-modal-card" style={{ maxWidth: '540px' }}>
        <div className="dni-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--amex-brand, #1e40af)'
              }}
            >
              <SlidersHorizontal size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                Configuración de Lote y Cupos
              </h3>
              <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)' }}>
                Ajusta la capacidad de la matriz y el tamaño para Word/PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="dni-modal-close-btn"
            title="Cerrar ajustes"
          >
            <X size={18} />
          </button>
        </div>
        <div className="dni-modal-body">
          <div className="form-group">
            <label style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--amex-ink, #0f172a)', fontWeight: 600, fontSize: '0.86rem' }}>
              <Layers size={16} style={{ color: 'var(--amex-brand, #1e40af)' }} />
              Cantidad total de cupos en la matriz:
            </label>
            <select
              value={totalSlots}
              onChange={async (e) => {
                const count = Number(e.target.value);
                setTotalSlots(count);
                await dniDb.saveSetting('totalSlots', count);
              }}
              className="form-select"
              style={{ marginTop: '6px' }}
            >
              <option value="50">50 Cupos (#001 a #050)</option>
              <option value="100">100 Cupos (#001 a #100) — Estándar</option>
              <option value="200">200 Cupos (#001 a #200)</option>
              <option value="300">300 Cupos (#001 a #300)</option>
              <option value="500">500 Cupos (#001 a #500)</option>
              <option value="1000">1000 Cupos (#0001 a #1000)</option>
            </select>
            <small style={{ color: 'var(--amex-ink-secondary, #475569)', fontSize: '0.74rem', marginTop: '5px', display: 'block' }}>
              Si cambias la cantidad, los expedientes ya cargados dentro del nuevo rango se conservan.
            </small>
          </div>

          <hr className="dni-modal-divider" />

          {/* Selector de Tamaño de DNI */}
          <div className="form-group">
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amex-brand, #1e40af)', fontWeight: 700, fontSize: '0.86rem', marginBottom: '8px' }}>
              <Ruler size={15} />
              Tamaño de los DNI en Hoja Word y PDF:
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label
                className={`dni-size-card ${printSize === 'xlarge' ? 'active' : ''}`}
                onClick={async () => {
                  setPrintSize('xlarge');
                  await dniDb.saveSetting('dniPrintSize', 'xlarge');
                  showToast('Tamaño Extra Grande (17.5 × 11.0 cm) guardado', 'success');
                }}
              >
                <input
                  type="radio"
                  name="printSizeOption"
                  checked={printSize === 'xlarge'}
                  onChange={() => {}}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--amex-ink, #0f172a)' }}>
                      Extra Grande (17.5 &times; 11.0 cm)
                    </span>
                    <span className="badge badge-ready" style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                      Por Defecto • Máximo Detalle
                    </span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)', marginTop: '3px', lineHeight: 1.4 }}>
                    Ocupación máxima de margen a margen (1.5 cm) en la hoja A4 para máxima nitidez y visibilidad de cada detalle.
                  </div>
                </div>
              </label>

              <label
                className={`dni-size-card ${printSize === 'large' ? 'active' : ''}`}
                onClick={async () => {
                  setPrintSize('large');
                  await dniDb.saveSetting('dniPrintSize', 'large');
                  showToast('Tamaño Grande (16.5 × 10.4 cm) guardado', 'success');
                }}
              >
                <input
                  type="radio"
                  name="printSizeOption"
                  checked={printSize === 'large'}
                  onChange={() => {}}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--amex-ink, #0f172a)' }}>
                      Grande (16.5 &times; 10.4 cm)
                    </span>
                    <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '4px', background: 'var(--amex-brand-subtle, #dbeafe)', border: '1px solid var(--amex-brand-border, #93c5fd)', color: 'var(--amex-brand, #1e40af)', fontWeight: 700 }}>
                      Ajustado
                    </span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)', marginTop: '3px', lineHeight: 1.4 }}>
                    Ocupa la mayor parte de la hoja A4 sin dejar espacios vacíos exagerados. Información y sellos del DNI 100% nítidos y legibles (1 sola página exacta).
                  </div>
                </div>
              </label>

              <label
                className={`dni-size-card ${printSize === 'standard' ? 'active' : ''}`}
                onClick={async () => {
                  setPrintSize('standard');
                  await dniDb.saveSetting('dniPrintSize', 'standard');
                  showToast('Tamaño Estándar (12.0 × 7.5 cm) guardado', 'info');
                }}
              >
                <input
                  type="radio"
                  name="printSizeOption"
                  checked={printSize === 'standard'}
                  onChange={() => {}}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--amex-ink, #0f172a)' }}>
                      Estándar (12.0 &times; 7.5 cm)
                    </span>
                    <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '4px', background: 'var(--amex-surface-subtle, #f1f5f9)', border: '1px solid var(--amex-border-strong, #cbd2df)', color: 'var(--amex-ink-secondary, #334155)', fontWeight: 600 }}>
                      Reglamentario
                    </span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)', marginTop: '3px', lineHeight: 1.4 }}>
                    Medida reglamentaria tradicional más pequeña, centrada en la hoja con amplios márgenes alrededor.
                  </div>
                </div>
              </label>
            </div>
          </div>

          <hr className="dni-modal-divider" />

          {/* Preferencia de sonido / volumen */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              background: 'var(--amex-surface-subtle, #f1f5f9)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '8px',
              padding: '12px 14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <div
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '8px',
                  background: soundEnabled ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-neutral-bg, #e2e8f0)',
                  border: `1px solid ${soundEnabled ? 'var(--amex-brand-border, #bfdbfe)' : 'var(--amex-border-strong, #cbd2df)'}`,
                  color: soundEnabled ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ink-muted, #64748b)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--amex-ink, #0f172a)' }}>
                  Sonidos de confirmación
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--amex-ink-secondary, #475569)' }}>
                  {soundEnabled ? 'Activados al pegar, completar o cambiar de cupo' : 'Silenciados en este navegador'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                await dniDb.saveSetting('soundEnabled', next);
                showToast(next ? 'Sonido activado' : 'Sonido silenciado', 'info');
              }}
              aria-pressed={soundEnabled}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
                background: soundEnabled ? 'var(--amex-brand, #1e40af)' : 'var(--amex-surface, #ffffff)',
                border: `1px solid ${soundEnabled ? 'var(--amex-brand, #1e40af)' : 'var(--amex-border-strong, #cbd2df)'}`,
                color: soundEnabled ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                transition: 'all 0.15s ease',
              }}
            >
              {soundEnabled ? 'Activado' : 'Silenciado'}
            </button>
          </div>

          <hr className="dni-modal-divider" />

          {/* Almacenamiento local y respaldo portátil (.json) */}
          <div className="dni-local-backup-card">
            <div className="dni-local-backup-header">
              <div className="dni-local-backup-title">
                <HardDrive size={16} />
                <span>Almacenamiento Local y Respaldo Portátil</span>
              </div>
              {usageLabel && (
                <span className="dni-local-usage-pill" title="Espacio usado en el navegador de esta PC">
                  {usageLabel} usados{storageStats?.persisted ? ' • Protegido' : ''}
                </span>
              )}
            </div>
            <p className="dni-local-backup-desc">
              Tus DNIs se guardan automáticamente en esta PC (IndexedDB) sin subir borradores a la nube ({loadedCount}{' '}
              {loadedCount === 1 ? 'expediente cargado' : 'expedientes cargados'}). Evita el modo incógnito para conservar tu avance.
            </p>
            <div className="dni-local-backup-actions">
              <button
                type="button"
                className="btn btn-secondary dni-backup-btn"
                onClick={onExportLocalBackup}
                disabled={loadedCount === 0 || isImporting}
                title="Descargar un archivo .json con todo el lote actual para respaldo o traslado a otra PC"
              >
                <Download size={14} />
                <span>Exportar respaldo (.json)</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary dni-backup-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
                title="Restaurar un archivo .json previamente exportado en este navegador"
              >
                <Upload size={14} />
                <span>{isImporting ? 'Importando...' : 'Importar respaldo (.json)'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setIsImporting(true);
                  const ok = await onImportLocalBackup(file);
                  setIsImporting(false);
                  if (ok) {
                    onClose();
                  }
                }}
              />
            </div>
          </div>

          <hr className="dni-modal-divider" />

          {/* Zona de peligro */}
          <div
            style={{
              background: 'var(--amex-danger-bg, #fef2f2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              borderRadius: '8px',
              padding: '14px 16px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--amex-danger, #b91c1c)', fontWeight: 700, fontSize: '0.88rem' }}>
              <AlertTriangle size={16} />
              <span>Zona de Peligro</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--amex-danger, #7f1d1d)', margin: '6px 0 12px 0', lineHeight: 1.4 }}>
              Borra todos los DNIs, números y fotos guardadas en este navegador para iniciar un nuevo lote de trabajo en blanco.
            </p>
            <button
              type="button"
              onClick={onOpenDeleteConfirm}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 14px',
                fontSize: '0.82rem',
                fontWeight: 600,
                borderRadius: '6px',
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid #f87171',
                color: 'var(--amex-danger, #b91c1c)',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--amex-danger-bg, #fee2e2)';
                e.currentTarget.style.borderColor = '#dc2626';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'var(--amex-surface, #ffffff)';
                e.currentTarget.style.borderColor = '#f87171';
              }}
            >
              <Trash2 size={15} />
              Borrar Todos los Datos del Lote
            </button>
          </div>
        </div>
        <div className="dni-modal-footer">
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary"
            style={{ minWidth: '90px' }}
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
