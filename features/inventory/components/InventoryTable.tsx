'use client';

import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Boxes,
  Camera,
  Edit3
} from 'lucide-react';
import ConfirmDeliveryModal from '../modals/ConfirmDeliveryModal';
import { Paquete } from '@/types';
import { InventorySortField, InventorySortDirection } from '../types';
import { hasRealTibPhotoUrl, isTibNoImageSentinel, splitPhotoUrls } from '@/lib/tib/cargoSystemHelpers';
import { formatFechaModificadoParts } from '@/lib/excelExport';
import RowActionsDropdown from './RowActionsDropdown';
import '../styles/inventory.css';

export interface InventoryTableProps {
  filteredPaquetes: Paquete[];
  paginatedPaquetes: Paquete[];
  selectedIds: string[];
  totalCount?: number;
  deliveringIds?: string[];
  recentlyDeliveredIds?: string[];
  onToggleSelect: (id: string) => void;
  onSelectAll: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onQuickDeliver?: (pkg: Paquete, tipoEntrega: string, detalleEntrega?: string) => Promise<void> | void;
  onUpdateDeliveryMethod?: (pkgId: string, tipoEntrega: string, detalleEntrega?: string) => Promise<boolean | void> | boolean | void;
  onOpenTransferModal: (pkg: Paquete) => void;
  onOpenEditModal: (pkg: Paquete) => void;
  onSelectThermalPkg: (pkg: Paquete) => void;
  onViewPdf: (url: string) => void;
  onOpenTibImage?: (pkg: Paquete) => void;
  onDeletePackage: (id: string, wrCode: string) => void;
  currentPage: number;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  pageSize: number;
  setPageSize: (size: number) => void;
  totalPages: number;
  sortField?: InventorySortField;
  sortDirection?: InventorySortDirection;
  onToggleSort?: (field: InventorySortField) => void;
}

export default function InventoryTable({
  filteredPaquetes,
  paginatedPaquetes,
  selectedIds,
  totalCount,
  deliveringIds = [],
  recentlyDeliveredIds = [],
  onToggleSelect,
  onSelectAll,
  onQuickDeliver,
  onUpdateDeliveryMethod,
  onOpenTransferModal,
  onOpenEditModal,
  onSelectThermalPkg,
  onViewPdf,
  onOpenTibImage,
  onDeletePackage,
  currentPage,
  setCurrentPage,
  pageSize,
  setPageSize,
  totalPages,
  sortField = 'registrado',
  sortDirection = 'desc',
  onToggleSort
}: InventoryTableProps) {
  const [deliveryModalPkg, setDeliveryModalPkg] = useState<Paquete | null>(null);
  const total = totalCount !== undefined ? totalCount : filteredPaquetes.length;

  const renderSortHeader = (field: InventorySortField, label: string) => {
    const isActive = sortField === field;
    const Icon = isActive ? (sortDirection === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <button
        type="button"
        onClick={() => onToggleSort?.(field)}
        title={
          isActive
            ? `Ordenado por ${label} (${sortDirection === 'desc' ? 'más reciente primero' : 'más antiguo primero'}). Clic para invertir.`
            : `Ordenar por ${label}`
        }
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          margin: 0,
          cursor: onToggleSort ? 'pointer' : 'default',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontWeight: 700,
          fontSize: 'inherit',
          color: isActive ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink-secondary, #334155)',
          whiteSpace: 'nowrap'
        }}
      >
        <span>{label}</span>
        <Icon style={{ width: '12px', height: '12px', opacity: isActive ? 1 : 0.45 }} />
      </button>
    );
  };

  const renderTimestampCell = (isoValue?: string | null) => {
    const parts = formatFechaModificadoParts(isoValue);
    if (!parts) {
      return <span style={{ color: 'var(--amex-ink-faint, #94a3b8)' }}>—</span>;
    }
    return (
      <div className="flex flex-col gap-0.5">
        <span className="amex-mono text-[11.5px] font-medium text-[var(--amex-ink,#0f172a)]">
          {parts.fecha}
        </span>
        <span className="amex-mono text-[10.5px] text-[var(--amex-ink-muted,#64748b)]">
          {parts.hora}
        </span>
      </div>
    );
  };

  const renderPagination = (position: 'top' | 'bottom') => {
    if (filteredPaquetes.length === 0) return null;

    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 bg-[var(--amex-surface-header,#fafbfc)] px-3.5 py-2 text-[12px] ${
          position === 'top'
            ? 'border-b border-[var(--amex-border,#e2e6ed)]'
            : 'border-t border-[var(--amex-border,#e2e6ed)]'
        }`}
      >
        <div className="flex items-center gap-2 text-[var(--amex-ink-muted,#64748b)]">
          <span>
            Mostrando <b className="amex-mono text-[var(--amex-ink,#0f172a)]">{total > 0 ? (currentPage - 1) * pageSize + 1 : 0}</b>–
            <b className="amex-mono text-[var(--amex-ink,#0f172a)]">{Math.min(currentPage * pageSize, total)}</b> de{' '}
            <b className="amex-mono text-[var(--amex-ink,#0f172a)]">{total}</b>
          </span>

          <span className="text-[var(--amex-border-strong,#cbd2df)]">|</span>

          <label className="flex items-center gap-1.5">
            <span>Filas:</span>
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="amex-mono rounded-[5px] border border-[var(--amex-border-strong,#cbd2df)] bg-[var(--amex-surface,#ffffff)] px-1.5 py-0.5 text-[11.5px] font-semibold text-[var(--amex-ink,#0f172a)]"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="amex-btn"
            style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
          >
            Anterior
          </button>

          <span className="amex-mono px-2 text-[11.5px] font-semibold text-[var(--amex-ink,#0f172a)]">
            {currentPage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            className="amex-btn"
            style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
          >
            Siguiente
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full overflow-hidden rounded-[8px] border border-[var(--amex-border,#e2e6ed)] bg-[var(--amex-surface,#ffffff)]">
      {renderPagination('top')}

      <div className="inv-table-scroll-container overflow-x-auto">
        <table className="w-full min-w-[1060px] border-collapse text-left text-[12px]">
          <thead className="sticky top-0 z-10 bg-[var(--amex-surface-subtle,#f6f7f9)]">
            <tr className="border-b border-[var(--amex-border,#e2e6ed)] text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[var(--amex-ink-secondary,#475569)]">
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={selectedIds.length > 0 && selectedIds.length === filteredPaquetes.length}
                  onChange={onSelectAll}
                />
              </th>
              <th className="px-3 py-2.5 whitespace-nowrap">Guía WR</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Tracking</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Cliente</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Empaque</th>
              <th className="px-3 py-2.5 whitespace-nowrap text-right">Peso</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Ubicación</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Estado AMEX</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Tipo Entrega</th>
              <th className="px-3 py-2.5 whitespace-nowrap">
                {renderSortHeader('registrado', 'Registrado')}
              </th>
              <th className="px-3 py-2.5 whitespace-nowrap">
                {renderSortHeader('modificado', 'Modificado')}
              </th>
              <th className="px-3 py-2.5 text-center whitespace-nowrap">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filteredPaquetes.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ textAlign: 'center', padding: '36px', color: 'var(--amex-ink-faint, #94a3b8)' }}>
                  <Boxes style={{ width: '40px', height: '40px', margin: '0 auto 8px auto', color: 'var(--amex-ink-faint, #cbd5e1)' }} />
                  <div style={{ fontWeight: 800, color: 'var(--amex-ink-muted, #64748b)' }}>
                    No se encontraron paquetes con los filtros seleccionados
                  </div>
                </td>
              </tr>
            ) : (
              paginatedPaquetes.map((pkg, index) => {
                const pos =
                  pkg.posicionEstante ||
                  (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : 'REC');
                const isSelected = selectedIds.includes(pkg.id);
                const isDelivering = deliveringIds?.includes(pkg.id);
                const isRecentlyDelivered = recentlyDeliveredIds?.includes(pkg.id);

                let rowBg = 'var(--amex-surface, #ffffff)';
                if (isRecentlyDelivered) {
                  rowBg = 'var(--amex-ok-bg, #ecfdf5)';
                } else if (isSelected) {
                  rowBg = 'var(--amex-brand-subtle, #eff6ff)';
                } else if (isDelivering) {
                  rowBg = 'var(--amex-canvas, #f8fafc)';
                }

                return (
                  <tr
                    key={pkg.id}
                    style={{
                      borderBottom: isRecentlyDelivered ? '1px solid var(--amex-ok-border, #a7f3d0)' : '1px solid var(--amex-border-subtle, #f1f5f9)',
                      background: rowBg,
                      transition: 'background-color 0.35s ease, border-color 0.35s ease, opacity 0.25s ease',
                      opacity: isDelivering ? 0.7 : 1
                    }}
                  >
                    <td style={{ padding: '10px 14px' }}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(pkg.id)}
                      />
                    </td>
                    <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div
                          style={{
                            fontWeight: 800,
                            color: 'var(--amex-ink, #0f172a)',
                            fontFamily: 'monospace',
                            fontSize: '13px'
                          }}
                        >
                          {pkg.numeroReciboBodega}
                        </div>
                        {onOpenTibImage && (() => {
                          const photoCount = splitPhotoUrls(pkg.tibImagenUrl).length;
                          const hasRealFoto = photoCount > 0 || hasRealTibPhotoUrl(pkg.tibImagenUrl);
                          const isNoImage = isTibNoImageSentinel(pkg.tibImagenUrl);
                          const label =
                            photoCount > 1
                              ? `Ver fotos (${photoCount})`
                              : hasRealFoto
                                ? 'Ver imagen'
                                : isNoImage
                                  ? 'Sin foto'
                                  : 'Consultar';
                          return (
                            <button
                              type="button"
                              title={
                                photoCount > 1
                                  ? `Ver galería de ${photoCount} fotos de recepción`
                                  : hasRealFoto
                                    ? 'Ver imagen de recepción'
                                    : isNoImage
                                      ? 'Sin fotografía registrada en Miami (clic para re-consultar)'
                                      : 'Consultar fotografía de recepción'
                              }
                              onClick={() => onOpenTibImage(pkg)}
                              style={{
                                background: hasRealFoto ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-canvas, #f8fafc)',
                                border: hasRealFoto ? '1px solid var(--amex-brand-border, #bfdbfe)' : '1px solid var(--amex-border, #e2e8f0)',
                                color: hasRealFoto ? 'var(--amex-brand, #1e40af)' : isNoImage ? 'var(--amex-ink-faint, #94a3b8)' : 'var(--amex-ink-muted, #64748b)',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                boxShadow: hasRealFoto ? '0 1px 2px rgba(30,64,175,0.08)' : 'none',
                                transition: 'background-color 0.15s ease, border-color 0.15s ease'
                              }}
                            >
                              <Camera style={{ width: '12px', height: '12px', flexShrink: 0 }} aria-hidden="true" />
                              <span>{label}</span>
                            </button>
                          );
                        })()}
                      </div>
                    </td>
                    <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: 'var(--amex-ink-secondary, #475569)',
                          fontFamily: 'monospace',
                          fontWeight: 600
                        }}
                      >
                        {pkg.tracking || ''}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[var(--amex-ink,#0f172a)]">
                        {pkg.nombreConsignatario || ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {(() => {
                        const rawTipo = (pkg.tipoEmpaque || 'CAJA').trim().toUpperCase();
                        return (
                          <span
                            className="amex-status-tag"
                            style={{ fontSize: 10.5, textTransform: 'uppercase' }}
                            title={pkg.descripcion || `Tipo de empaque: ${rawTipo}`}
                          >
                            {rawTipo}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-right">
                      <span className="amex-mono font-semibold text-[var(--amex-ink,#0f172a)]">
                        {pkg.pesoKg !== null && pkg.pesoKg !== undefined && Number(pkg.pesoKg) > 0 ? Number(pkg.pesoKg).toFixed(2) : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`amex-status-tag amex-mono ${
                          pos.startsWith('REC') ? 'amex-status-tag--amber' : 'amex-status-tag--info'
                        }`}
                      >
                        {pos}
                      </span>
                    </td>
                    {/* ESTADO AMEX (Operativo Interno) */}
                    <td className="px-3 py-2 whitespace-nowrap">
                      {isDelivering ? (
                        <span className="amex-status-tag amex-status-tag--ok">
                          <span className="w-2.5 h-2.5 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin" />
                          Entregando...
                        </span>
                      ) : isRecentlyDelivered || pkg.estadoAmex === 'entregado' ? (
                        <span className="amex-status-tag amex-status-tag--ok">
                          <span className="amex-dot" style={{ background: '#15803d' }} />
                          Entregado
                        </span>
                      ) : pkg.estadoAmex === 'en_ruta' ? (
                        <span className="amex-status-tag amex-status-tag--info">
                          <span className="amex-dot" style={{ background: '#1e40af' }} />
                          En ruta
                        </span>
                      ) : pkg.estadoAmex === 'en_almacen' || pkg.estadoAmex === 'recibido' || pkg.estadoAmex === 'listo_recojo' ? (
                        <span className="amex-status-tag">
                          <span className="amex-dot" style={{ background: '#475569' }} />
                          En almacén
                        </span>
                      ) : (
                        <span className="amex-status-tag">
                          {(pkg.estadoAmex || 'En almacén').replaceAll('_', ' ')}
                        </span>
                      )}
                    </td>

                    {/* TIPO DE ENTREGA */}
                    <td className="px-3 py-2 whitespace-nowrap">
                      {isRecentlyDelivered || pkg.estadoAmex === 'entregado' ? (
                        <div className="inline-flex items-center gap-1.5">
                          {(() => {
                            const tipo = pkg.tipoEntrega || 'Presencial';
                            if (tipo === 'Agencia') {
                              return (
                                <span
                                  className="amex-status-tag amex-status-tag--amber"
                                  title={pkg.detalleEntrega ? `Agencia: ${pkg.detalleEntrega}` : 'Agencia Externa'}
                                >
                                  {pkg.detalleEntrega || 'Agencia'}
                                </span>
                              );
                            }
                            if (tipo === 'Domicilio') {
                              return (
                                <span
                                  className="amex-status-tag amex-status-tag--ok"
                                  title="Entrega con Móvil/Carro AMEX a Domicilio"
                                >
                                  A domicilio
                                </span>
                              );
                            }
                            if (tipo === 'Motorizado o Carro' || tipo === 'Motorizado') {
                              return (
                                <span
                                  className="amex-status-tag"
                                  title={`Motorizado o carro contratado por el cliente${pkg.detalleEntrega ? ': ' + pkg.detalleEntrega : ''}`}
                                >
                                  Motorizado / Carro
                                </span>
                              );
                            }
                            return (
                              <span
                                className="amex-status-tag amex-status-tag--info"
                                title="Retiro presencial en mostrador Lince"
                              >
                                Presencial
                              </span>
                            );
                          })()}
                          <button
                            type="button"
                            title="Modificar modalidad de entrega"
                            onClick={() => setDeliveryModalPkg(pkg)}
                            className="inline-flex items-center rounded-[4px] p-1 text-[var(--amex-ink-faint,#94a3b8)] hover:bg-[var(--amex-surface-subtle,#f1f3f6)] hover:text-[var(--amex-brand,#1e40af)]"
                          >
                            <Edit3 style={{ width: 12, height: 12 }} />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[var(--amex-ink-faint,#94a3b8)]">—</span>
                      )}
                    </td>

                    {/* REGISTRADO (Fecha permanente de ingreso al almacén, idéntico a TIB: DD/MM/AAAA HH:mm:ss) */}
                    <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                      {renderTimestampCell(pkg.creadoEn)}
                    </td>

                    {/* MODIFICADO (Fecha y Hora de última modificación, idéntico a TIB: DD/MM/AAAA HH:mm:ss) */}
                    <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                      {renderTimestampCell(pkg.actualizadoEn || pkg.creadoEn)}
                    </td>
                    <td style={{ padding: '8px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <RowActionsDropdown
                        pkg={pkg}
                        index={index}
                        totalRows={paginatedPaquetes.length}
                        isDelivering={isDelivering}
                        onQuickDeliver={onQuickDeliver ? (p) => {
                          setDeliveryModalPkg(p);
                        } : undefined}
                        onOpenTransferModal={onOpenTransferModal}
                        onOpenEditModal={onOpenEditModal}
                        onSelectThermalPkg={onSelectThermalPkg}
                        onViewPdf={onViewPdf}
                        onOpenTibImage={onOpenTibImage}
                        onDeletePackage={onDeletePackage}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Paginación Inferior */}
      {renderPagination('bottom')}

      {/* Modal de Confirmación y Modalidad de Entrega */}
      {deliveryModalPkg && (
        <ConfirmDeliveryModal
          isOpen={Boolean(deliveryModalPkg)}
          pkg={deliveryModalPkg}
          onClose={() => setDeliveryModalPkg(null)}
          onConfirmDelivery={async (p, tipoEntrega, detalleEntrega) => {
            if (p.estadoAmex === 'entregado') {
              if (onUpdateDeliveryMethod) {
                await onUpdateDeliveryMethod(p.id, tipoEntrega, detalleEntrega);
              }
            } else {
              if (onQuickDeliver) {
                await onQuickDeliver(p, tipoEntrega, detalleEntrega);
              }
            }
          }}
        />
      )}
    </div>
  );
}
