'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ActaEntregaData } from '../types';
import {
  calculateActaTotals,
  formatPesoKg,
  getResolvedActaItems,
} from '../utils/actaPackages';
import { extractPrimerNombre } from '@/lib/auth/userUtils';
import { formatLimaTimestampWithSeconds } from '../utils/actaPrintMeta';

interface ActaDocumentPreviewProps {
  data: ActaEntregaData;
  currentUser?: { nombre?: string | null; email?: string | null } | null;
}

export default function ActaDocumentPreview({ data, currentUser }: ActaDocumentPreviewProps) {
  const items = useMemo(() => getResolvedActaItems(data), [data]);
  const totals = useMemo(() => calculateActaTotals(items), [items]);
  const countLabel = `${totals.totalPaquetes} ${totals.totalPaquetes === 1 ? 'PAQUETE' : 'PAQUETES'}`;
  const operatorName = extractPrimerNombre(currentUser?.nombre, currentUser?.email);

  const [liveTimestamp, setLiveTimestamp] = useState<string>('');

  useEffect(() => {
    const tick = () => setLiveTimestamp(formatLimaTimestampWithSeconds(new Date()));
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  // Selección de Logo según configuración
  const logoSrc = data.logoStyle === 'original'
    ? '/logo-amex.jpg'
    : data.logoStyle === 'badge'
      ? '/images/logo-amex-badge.jpg'
      : '/images/logo-amex-clean.png';

  return (
    <div className="acta-document-container" id="acta-print-area">
      <div className="acta-a4-sheet">
        {/* Encabezado Simple: Logo AMEX Courier + Título */}
        <div className="acta-header-row">
          <div className="acta-logo-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoSrc}
              alt="Logo AMEX Courier"
              className={`acta-logo-img ${data.logoStyle === 'clean' ? 'is-clean' : 'is-badge'}`}
            />
          </div>
          <div className="acta-title-wrap">
            <h1 className="acta-main-title">ACTA DE ENTREGA</h1>
          </div>
        </div>

        {/* 1. Tabla Superior de Datos (Simple 3 filas) */}
        <table className="acta-meta-table">
          <tbody>
            <tr>
              <td className="acta-meta-label">Fecha:</td>
              <td className="acta-meta-value">{data.fecha || '—'}</td>
            </tr>
            <tr>
              <td className="acta-meta-label">Remitente:</td>
              <td className="acta-meta-value">{data.remitente || 'AMEX COURIER'}</td>
            </tr>
            <tr>
              <td className="acta-meta-label">Destinatario:</td>
              <td className="acta-meta-value font-bold-name">
                {data.destinatario ? data.destinatario.toUpperCase() : '____________________________________'}
              </td>
            </tr>
          </tbody>
        </table>

        {/* 2. Tabla Detallada de Paquetes (Diseño simple + tipografía tabular legible) */}
        <div className="acta-table-section">
          <table className="acta-items-table">
            <thead>
              <tr>
                <th className="col-idx">#</th>
                <th className="col-wr">Código Warehouse</th>
                <th className="col-tracking">Tracking</th>
                <th className="col-consignatario">Consignatario</th>
                <th className="col-tipo">Tipo</th>
                <th className="col-peso">Peso (kg)</th>
              </tr>
            </thead>
            <tbody>
              {items.length > 0 ? (
                <>
                  {items.map((item, idx) => (
                    <tr key={`${item.wr}-${idx}`}>
                      <td className="col-idx">{idx + 1}</td>
                      <td className="col-wr">{item.wr}</td>
                      <td className="col-tracking">{item.tracking || '—'}</td>
                      <td className="col-consignatario">{item.consignatario || '—'}</td>
                      <td className="col-tipo">{item.tipo || '—'}</td>
                      <td className="col-peso">{formatPesoKg(item.pesoKg)}</td>
                    </tr>
                  ))}
                  {/* Fila única de totales al pie de la tabla */}
                  <tr className="acta-items-total-row">
                    <td colSpan={4} className="acta-total-label-cell">
                      TOTAL ENTREGADO: {countLabel}
                    </td>
                    <td className="col-tipo acta-total-sub-cell">PESO TOTAL</td>
                    <td className="col-peso acta-total-weight-cell">
                      {totals.conPesoCount > 0 ? `${totals.totalPesoKg.toFixed(2)} kg` : '—'}
                    </td>
                  </tr>
                </>
              ) : (
                <tr>
                  <td colSpan={6} className="acta-items-empty-cell">
                    [Sin paquetes agregados — pega tus códigos WR y pulsa &quot;Cruzar con TIB&quot;]
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Bloque Final Unido: Cargo + Recibido por + Firma (nunca se parte a la mitad al imprimir) */}
        <div className="acta-footer-sign-block">
          {/* 3. Cláusula de Cargo y Conformidad */}
          <div className="acta-cargo-clause">
            <div className="acta-cargo-line-1">
              <span className="acta-cargo-tag">CARGO: </span>
              <span className="acta-cargo-underlined">
                Certifico que he recibido el(los) paquete(s) indicado(s)
              </span>
            </div>
            <div className="acta-cargo-line-2">
              <span className="acta-cargo-underlined">
                anteriormente en buen estado y conforme a lo descrito.
              </span>
            </div>
          </div>

          {/* 4. Tabla Recibido Por (Simple con renglones amplios) */}
          <div className="acta-recibido-section">
            <div className="acta-recibido-header">
              Recibido por
            </div>
            <table className="acta-recibido-table">
              <tbody>
                <tr>
                  <td className="acta-field-label">Nombre:</td>
                  <td className="acta-field-fill">
                    {data.recibidoPorNombre || ''}
                  </td>
                </tr>
                <tr>
                  <td className="acta-field-label">DNI, CE:</td>
                  <td className="acta-field-fill">
                    {data.recibidoPorDni || ''}
                  </td>
                </tr>
                <tr>
                  <td className="acta-field-label">Fecha:</td>
                  <td className="acta-field-fill">
                    {data.recibidoPorFecha || ''}
                  </td>
                </tr>
                <tr>
                  <td className="acta-field-label">Hora:</td>
                  <td className="acta-field-fill">
                    {data.recibidoPorHora || ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 5. Línea de Firma */}
          <div className="acta-signature-section">
            <span className="acta-sig-label">Firma:</span>
            <div className="acta-sig-line"></div>
          </div>
        </div>

        {/* 6. Pie de página de trazabilidad (trabajador + hora exacta Perú + paginación) */}
        <footer className="acta-page-footer" aria-label="Información de emisión del acta">
          <span className="acta-page-footer__meta">
            Emitido por {operatorName} · {liveTimestamp || '—'}
          </span>
          <span className="acta-page-footer__pages">
            {items.length > 18 ? 'Página 1 de N al imprimir' : 'Página 1 de 1'}
          </span>
        </footer>
      </div>
    </div>
  );
}
