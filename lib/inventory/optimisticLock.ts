import type { Paquete, TipoEstadoAmex } from '@/types';

export interface PackageConflictDetails {
  packageId: string;
  wr: string;
  expectedPackage: Paquete;
  freshPackage: Paquete | null;
  deleted: boolean;
  changedFields: string[];
  updatedAtLabel?: string;
}

export function formatAmexStatusLabel(status?: TipoEstadoAmex | string | null): string {
  switch (status) {
    case 'entregado':
      return 'Entregado';
    case 'en_ruta':
      return 'En Ruta';
    case 'en_almacen':
    case 'recibido':
    case 'listo_recojo':
    default:
      return 'En Almacén';
  }
}

function normalizeStatus(status?: string | null): string {
  if (!status || status === 'recibido' || status === 'listo_recojo') return 'en_almacen';
  return status;
}

function formatTimestampPe(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return undefined;
  try {
    return new Intl.DateTimeFormat('es-PE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(parsed);
  } catch {
    return iso;
  }
}

/**
 * Compara la versión del paquete que el usuario tenía abierta en pantalla/modal contra
 * la fila fresca en Supabase (`paquetes`).
 *
 * Retorna `null` si no hubo cambios concurrentes, o un detalle estructurado del conflicto
 * si otro usuario modificó o eliminó el WR mientras tanto.
 */
export function detectPackageConflict(
  expectedPkg: Paquete,
  freshRow: Record<string, unknown> | null,
  mapRow: (row: Record<string, unknown>) => Paquete
): PackageConflictDetails | null {
  if (!freshRow || Boolean(freshRow.eliminado_en)) {
    return {
      packageId: expectedPkg.id,
      wr: expectedPkg.numeroReciboBodega,
      expectedPackage: expectedPkg,
      freshPackage: null,
      deleted: true,
      changedFields: ['El paquete fue enviado a la papelera (eliminado) por otro usuario'],
      updatedAtLabel: formatTimestampPe(
        (freshRow?.eliminado_en as string | undefined) || undefined
      ),
    };
  }

  const freshPkg = mapRow(freshRow);
  const changedFields: string[] = [];

  const expectedStatus = normalizeStatus(expectedPkg.estadoAmex);
  const freshStatus = normalizeStatus(freshPkg.estadoAmex);
  if (expectedStatus !== freshStatus) {
    changedFields.push(
      `Estado AMEX: ${formatAmexStatusLabel(expectedStatus)} → ${formatAmexStatusLabel(freshStatus)}`
    );
  }

  const expectedPos = (expectedPkg.posicionEstante || '').trim().toUpperCase();
  const freshPos = (freshPkg.posicionEstante || '').trim().toUpperCase();
  if (expectedPos && freshPos && expectedPos !== freshPos) {
    changedFields.push(`Ubicación física: ${expectedPos} → ${freshPos}`);
  }

  const expectedUbic = (expectedPkg.ubicacionActual || '').trim();
  const freshUbic = (freshPkg.ubicacionActual || '').trim();
  if (expectedUbic && freshUbic && expectedUbic !== freshUbic) {
    changedFields.push(`Sede/Destino: ${expectedUbic} → ${freshUbic}`);
  }

  const expectedDelivery = `${expectedPkg.tipoEntrega || ''}|${expectedPkg.detalleEntrega || ''}`.trim();
  const freshDelivery = `${freshPkg.tipoEntrega || ''}|${freshPkg.detalleEntrega || ''}`.trim();
  if (expectedDelivery !== freshDelivery && freshPkg.tipoEntrega) {
    const label = freshPkg.detalleEntrega
      ? `${freshPkg.tipoEntrega} (${freshPkg.detalleEntrega})`
      : freshPkg.tipoEntrega;
    changedFields.push(`Modalidad de entrega: ${label}`);
  }

  const expectedMs = expectedPkg.actualizadoEn ? Date.parse(expectedPkg.actualizadoEn) : NaN;
  const freshMs = freshPkg.actualizadoEn ? Date.parse(freshPkg.actualizadoEn) : NaN;
  const hasNewerTimestamp =
    !Number.isNaN(expectedMs) && !Number.isNaN(freshMs) && freshMs > expectedMs + 500;

  if (changedFields.length === 0 && !hasNewerTimestamp) {
    return null;
  }

  if (changedFields.length === 0 && hasNewerTimestamp) {
    changedFields.push('Otro usuario actualizó los datos de este WR recientemente');
  }

  return {
    packageId: expectedPkg.id,
    wr: expectedPkg.numeroReciboBodega,
    expectedPackage: expectedPkg,
    freshPackage: freshPkg,
    deleted: false,
    changedFields,
    updatedAtLabel: formatTimestampPe(freshPkg.actualizadoEn),
  };
}

/**
 * Formatea un mensaje claro en español para `alertDialog` explicando el conflicto
 * detectado y confirmando que los datos ya se actualizaron en pantalla.
 */
export function formatConflictDialogMessage(conflicts: PackageConflictDetails[]): string {
  if (conflicts.length === 0) return '';

  if (conflicts.length === 1) {
    const c = conflicts[0];
    const timeSuffix = c.updatedAtLabel ? ` (actualizado el ${c.updatedAtLabel})` : '';
    const details = c.changedFields.map((line) => `• ${line}`).join('\n');

    if (c.deleted) {
      return `El paquete WR #${c.wr} ya no está activo en inventario${timeSuffix}.\n\n${details}\n\nNo se aplicó tu cambio y se actualizó tu vista.`;
    }

    return `El paquete WR #${c.wr} fue modificado por otro usuario antes de guardar${timeSuffix}.\n\nCambios actuales en la base de datos:\n${details}\n\nTu guardado se canceló por seguridad y ya recargamos los datos actuales en pantalla para que decidas nuevamente.`;
  }

  const preview = conflicts
    .slice(0, 5)
    .map((c) => `• WR #${c.wr}: ${c.changedFields[0] || 'Modificado por otro usuario'}`)
    .join('\n');
  const more = conflicts.length > 5 ? `\n… y ${conflicts.length - 5} paquete(s) más.` : '';

  return `${conflicts.length} paquete(s) fueron modificados por otro usuario antes de guardar:\n\n${preview}${more}\n\nLa operación se canceló por seguridad y ya actualizamos los datos reales en pantalla para que verifiques antes de reintentar.`;
}
