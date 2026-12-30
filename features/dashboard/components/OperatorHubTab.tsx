'use client';

import React, { useMemo } from 'react';
import { ArrowRight, Boxes, LayoutGrid, PackagePlus, RefreshCw, ScanBarcode } from 'lucide-react';
import type { Paquete, ScannedLog } from '@/types';
import { getLimaDateString } from '@/lib/utils/limaDate';
import {
  SYSTEM_MODULES,
  hasModuleAccess,
  type UserAccessContext
} from '@/lib/navigation/registry';
import '../styles/dashboard-precision.css';
import '../styles/dashboard-mobile.css';

interface OperatorHubTabProps {
  currentUser?: (UserAccessContext & { nombre?: string; email?: string }) | null;
  paquetes?: Paquete[];
  scannedLogs?: ScannedLog[];
  onNavigateTab: (tabId: string) => void;
  onRefreshData?: () => Promise<void>;
}

const MODULE_DESCRIPTIONS: Record<string, string> = {
  'mm-lince': 'Control de stock físico, anaqueles, pisos y estados logísticos.',
  scanner: 'Lectura de barras/QR y asignación rápida a ubicaciones de almacén.',
  'info-amex': 'Comprobantes, fotografías de cajas y documentación adjunta.',
  auditoria: 'Registro de movimientos, eventos de escaneo y trazabilidad.',
  'despacho-rutas': 'Rutas de entrega, choferes y notificaciones por WhatsApp.',
  'fico-cobros': 'Fletes, cargos, vouchers bancarios y liquidación.',
  'rotulos-a4': 'Rótulos térmicos y plantillas A4 para agencias.',
  'boletas-shalom': 'Boletas y comprobantes de envío a red Shalom.',
  'formato-entrega': 'Actas de entrega y constancias de recepción.',
  'dni-matrix': 'Procesamiento OCR y matriz de documentos DNI.',
  'live-sheets': 'Hojas de cálculo en vivo vinculadas a manifiestos.',
  herramientas: 'Utilidades operativas y separador de WRs.',
};

export default function OperatorHubTab({
  currentUser,
  paquetes = [],
  scannedLogs = [],
  onNavigateTab,
  onRefreshData
}: OperatorHubTabProps) {
  const allowedModules = useMemo(() => {
    if (!currentUser) return [];
    return SYSTEM_MODULES.filter(
      (m) => m.id !== 'dashboard' && hasModuleAccess(currentUser, m.tabId)
    );
  }, [currentUser]);

  const paquetesEnAlmacen = useMemo(
    () => paquetes.filter((p) => p.ubicacionActual === 'AmexLince' && p.estadoAmex !== 'entregado').length,
    [paquetes]
  );

  const paquetesRecibidosHoy = useMemo(() => {
    const today = getLimaDateString();
    return paquetes.filter((p) => {
      if (!p.creadoEn) return false;
      const d = new Date(p.creadoEn);
      return !Number.isNaN(d.getTime()) && getLimaDateString(d) === today;
    }).length;
  }, [paquetes]);

  const firstName = (currentUser?.nombre || 'Operador').split(' ')[0];

  return (
    <div className="op-hub-canvas">
      <header className="ops-header">
        <div className="ops-header__left">
          <h1 className="ops-header__title">Mi Estación · {firstName}</h1>
          <span className="ops-header__meta">
            <span>{currentUser?.rol || 'Operador Logístico'}</span>
            <span aria-hidden="true">·</span>
            <span>Sede Lince</span>
          </span>
        </div>

        {onRefreshData && (
          <button type="button" className="amex-btn" onClick={() => void onRefreshData()}>
            <RefreshCw size={13} strokeWidth={1.75} />
            <span>Actualizar</span>
          </button>
        )}
      </header>

      <section className="ops-kpi-strip" aria-label="Resumen del turno">
        <div className="ops-kpi-cell" style={{ cursor: 'default' }}>
          <div className="ops-kpi-cell__label">
            <span>En almacén Lince</span>
            <span className="ops-kpi-cell__icon-badge ops-kpi-cell__icon-badge--brand" aria-hidden="true">
              <Boxes size={14} strokeWidth={1.8} />
            </span>
          </div>
          <span className="ops-kpi-cell__value">{paquetesEnAlmacen}</span>
          <span className="ops-kpi-cell__foot">bultos activos</span>
        </div>
        <div className="ops-kpi-cell" style={{ cursor: 'default' }}>
          <div className="ops-kpi-cell__label">
            <span>Ingresos hoy</span>
            <span className="ops-kpi-cell__icon-badge ops-kpi-cell__icon-badge--ok" aria-hidden="true">
              <PackagePlus size={14} strokeWidth={1.8} />
            </span>
          </div>
          <span className="ops-kpi-cell__value">{paquetesRecibidosHoy}</span>
          <span className="ops-kpi-cell__foot">recepcionados</span>
        </div>
        <div className="ops-kpi-cell" style={{ cursor: 'default' }}>
          <div className="ops-kpi-cell__label">
            <span>Tus escaneos</span>
            <span className="ops-kpi-cell__icon-badge ops-kpi-cell__icon-badge--amber" aria-hidden="true">
              <ScanBarcode size={14} strokeWidth={1.8} />
            </span>
          </div>
          <span className="ops-kpi-cell__value">{scannedLogs.length}</span>
          <span className="ops-kpi-cell__foot">en sesión actual</span>
        </div>
        <div className="ops-kpi-cell" style={{ cursor: 'default' }}>
          <div className="ops-kpi-cell__label">
            <span>Módulos habilitados</span>
            <span className="ops-kpi-cell__icon-badge ops-kpi-cell__icon-badge--info" aria-hidden="true">
              <LayoutGrid size={14} strokeWidth={1.8} />
            </span>
          </div>
          <span className="ops-kpi-cell__value">{allowedModules.length}</span>
          <span className="ops-kpi-cell__foot">según tu rol</span>
        </div>
      </section>

      <section aria-label="Módulos asignados">
        <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--amex-ink-muted)', marginBottom: 12 }}>
          Herramientas asignadas
        </div>

        <div className="op-hub-grid">
          {allowedModules.map((m) => {
            const cleanName = m.label.replace(/^\d+\.\s*/, '');
            return (
              <div key={m.id} className="op-hub-card">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--amex-ink)', margin: 0 }}>{cleanName}</h2>
                    <span className={`op-hub-card__icon op-hub-card__icon--${m.category}`} aria-hidden="true">
                      <LayoutGrid size={14} strokeWidth={1.8} />
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--amex-ink-muted)', margin: 0, lineHeight: 1.45 }}>
                    {MODULE_DESCRIPTIONS[m.id] || 'Herramienta operativa habilitada para tus funciones.'}
                  </p>
                </div>

                {m.id === 'scanner' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button type="button" className="amex-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => onNavigateTab('scanner-slotting')}>Asignar</button>
                      <button type="button" className="amex-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => onNavigateTab('scanner-lookup')}>Localizar</button>
                      <button type="button" className="amex-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => onNavigateTab('scanner-delivery')}>Despachar</button>
                      <button type="button" className="amex-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => onNavigateTab('scanner-relocate')}>Reubicar</button>
                    </div>
                    <button type="button" className="amex-btn amex-btn--primary" onClick={() => onNavigateTab('mobile-scanner')}>
                      <span>Abrir Escáner</span>
                      <ArrowRight size={13} strokeWidth={1.75} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="amex-btn"
                    style={{ width: '100%', justifyContent: 'space-between' }}
                    onClick={() => onNavigateTab(m.tabId)}
                  >
                    <span>Abrir {m.shortLabel}</span>
                    <ArrowRight size={13} strokeWidth={1.75} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
