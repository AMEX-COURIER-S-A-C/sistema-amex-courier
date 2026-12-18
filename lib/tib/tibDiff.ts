import type { NormalizedTibItem } from '@/lib/tib/apiClient';
import { hasRealTibPhotoUrl, sanitizeTibPhotoForExternal } from '@/lib/tib/cargoSystemHelpers';

export type TibDiffFieldKey =
  | 'cliente'
  | 'tracking'
  | 'peso'
  | 'empaque'
  | 'estadoTib'
  | 'imagenes';

export interface TibSyncFieldsSelection {
  cliente: boolean;
  tracking: boolean;
  peso: boolean;
  empaque: boolean;
  estadoTib: boolean;
  imagenes: boolean;
}

export interface DbPackageSnapshot {
  id: string;
  numero_recibo_bodega: string | null;
  tracking: string | null;
  nombre_consignatario: string | null;
  peso_kg: number | string | null;
  tipo_empaque: string | null;
  estado_tib: string | null;
  tib_imagen_url: string | null;
  tib_ticket_pdf_url: string | null;
  ubicacion_actual: string | null;
  posicion_estante: string | null;
  estado_amex: string | null;
}

export interface TibFieldDiff {
  field: TibDiffFieldKey;
  label: string;
  before: string;
  after: string;
}

export interface TibPackageDiffItem {
  id: string;
  wr: string;
  posicionEstante: string;
  estadoAmex: string;
  tibSource: 'tib_v2' | 'tib_v1';
  fecModify: string;
  changedFields: TibDiffFieldKey[];
  diffs: TibFieldDiff[];
  nextValues: {
    cliente?: string;
    tracking?: string;
    pesoKg?: number | null;
    empaque?: string;
    estadoTib?: string;
    fotoUrl?: string | null;
    ticketUrl?: string | null;
  };
}

function normText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Compara un registro local de `paquetes` contra el registro más reciente obtenido de TIB (v1/v2)
 * y retorna solo los campos que presentan diferencia real.
 */
export function computeTibPackageDiff(
  pkg: DbPackageSnapshot,
  tib: NormalizedTibItem
): TibPackageDiffItem | null {
  const diffs: TibFieldDiff[] = [];
  const changedFields: TibDiffFieldKey[] = [];

  const currCliente = normText(pkg.nombre_consignatario);
  const nextCliente = normText(tib.cliente);
  if (nextCliente && currCliente.toUpperCase() !== nextCliente.toUpperCase()) {
    changedFields.push('cliente');
    diffs.push({
      field: 'cliente',
      label: 'Consignatario',
      before: currCliente || '(vacío)',
      after: nextCliente,
    });
  }

  const currTracking = normText(pkg.tracking);
  const nextTracking = normText(tib.tracking);
  if (nextTracking && currTracking.toUpperCase() !== nextTracking.toUpperCase()) {
    changedFields.push('tracking');
    diffs.push({
      field: 'tracking',
      label: 'Tracking',
      before: currTracking || '(sin tracking)',
      after: nextTracking,
    });
  }

  const currPeso =
    pkg.peso_kg !== null && pkg.peso_kg !== undefined && pkg.peso_kg !== ''
      ? Number(pkg.peso_kg)
      : null;
  const nextPeso = tib.peso;
  if (
    nextPeso !== null &&
    nextPeso > 0 &&
    (currPeso === null || Number.isNaN(currPeso) || Math.abs(currPeso - nextPeso) > 0.005)
  ) {
    changedFields.push('peso');
    diffs.push({
      field: 'peso',
      label: 'Peso (kg)',
      before: currPeso !== null && !Number.isNaN(currPeso) ? `${currPeso} kg` : '(vacío)',
      after: `${nextPeso} kg`,
    });
  }

  const currEmpaque = normText(pkg.tipo_empaque).toUpperCase();
  const nextEmpaque = normText(tib.tipoEmpaque).toUpperCase();
  if (nextEmpaque && currEmpaque !== nextEmpaque) {
    changedFields.push('empaque');
    diffs.push({
      field: 'empaque',
      label: 'Empaque',
      before: currEmpaque || '(vacío)',
      after: nextEmpaque,
    });
  }

  const currEstadoTib = normText(pkg.estado_tib);
  const nextEstadoTib = normText(tib.estadoBd);
  if (nextEstadoTib && currEstadoTib.toLowerCase() !== nextEstadoTib.toLowerCase()) {
    changedFields.push('estadoTib');
    diffs.push({
      field: 'estadoTib',
      label: 'Estado TIB',
      before: currEstadoTib || '(vacío)',
      after: nextEstadoTib,
    });
  }

  const fotoChanged = Boolean(
    tib.fotoUrl && normText(sanitizeTibPhotoForExternal(pkg.tib_imagen_url)) !== normText(tib.fotoUrl)
  );
  const ticketChanged = Boolean(tib.ticketUrl && normText(pkg.tib_ticket_pdf_url) !== normText(tib.ticketUrl));
  if (fotoChanged || ticketChanged) {
    changedFields.push('imagenes');
    diffs.push({
      field: 'imagenes',
      label: 'Foto / Ticket',
      before: hasRealTibPhotoUrl(pkg.tib_imagen_url) || pkg.tib_ticket_pdf_url ? 'Media previa' : '(sin media)',
      after: 'Media actualizada TIB',
    });
  }

  if (changedFields.length === 0) return null;

  return {
    id: pkg.id,
    wr: normText(pkg.numero_recibo_bodega) || tib.wr,
    posicionEstante: normText(pkg.posicion_estante) || 'OFI',
    estadoAmex: normText(pkg.estado_amex) || 'en_almacen',
    tibSource: tib.source === 'tib_v1' ? 'tib_v1' : 'tib_v2',
    fecModify: tib.fecModify || tib.fecRegister || '',
    changedFields,
    diffs,
    nextValues: {
      ...(nextCliente ? { cliente: nextCliente } : {}),
      ...(nextTracking ? { tracking: nextTracking } : {}),
      ...(nextPeso !== null && nextPeso > 0 ? { pesoKg: nextPeso } : {}),
      ...(nextEmpaque ? { empaque: nextEmpaque } : {}),
      ...(nextEstadoTib ? { estadoTib: nextEstadoTib } : {}),
      ...(tib.fotoUrl ? { fotoUrl: tib.fotoUrl } : {}),
      ...(tib.ticketUrl ? { ticketUrl: tib.ticketUrl } : {}),
    },
  };
}

/**
 * Construye el payload de actualización selectivo para `paquetes` según los checkboxes elegidos.
 * Nunca modifica `estado_amex`, `ubicacion_actual`, `anaquel`, `piso` ni `posicion_estante`.
 */
export function buildSelectiveTibUpdatePayload(
  diff: TibPackageDiffItem,
  selectedFields: TibSyncFieldsSelection,
  nowIso = new Date().toISOString()
): { payload: Record<string, unknown>; appliedLabels: string[] } {
  const payload: Record<string, unknown> = { actualizado_en: nowIso };
  const appliedLabels: string[] = [];

  if (selectedFields.cliente && diff.changedFields.includes('cliente') && diff.nextValues.cliente) {
    payload.nombre_consignatario = diff.nextValues.cliente;
    appliedLabels.push(`Cliente=${diff.nextValues.cliente}`);
  }
  if (selectedFields.tracking && diff.changedFields.includes('tracking') && diff.nextValues.tracking) {
    payload.tracking = diff.nextValues.tracking;
    appliedLabels.push(`Tracking=${diff.nextValues.tracking}`);
  }
  if (selectedFields.peso && diff.changedFields.includes('peso') && diff.nextValues.pesoKg !== undefined) {
    payload.peso_kg = diff.nextValues.pesoKg;
    appliedLabels.push(`Peso=${diff.nextValues.pesoKg}kg`);
  }
  if (selectedFields.empaque && diff.changedFields.includes('empaque') && diff.nextValues.empaque) {
    payload.tipo_empaque = diff.nextValues.empaque;
    appliedLabels.push(`Empaque=${diff.nextValues.empaque}`);
  }
  if (selectedFields.estadoTib && diff.changedFields.includes('estadoTib') && diff.nextValues.estadoTib) {
    payload.estado_tib = diff.nextValues.estadoTib;
    appliedLabels.push(`EstadoTIB=${diff.nextValues.estadoTib}`);
  }
  if (selectedFields.imagenes && diff.changedFields.includes('imagenes')) {
    if (diff.nextValues.fotoUrl) payload.tib_imagen_url = diff.nextValues.fotoUrl;
    if (diff.nextValues.ticketUrl) payload.tib_ticket_pdf_url = diff.nextValues.ticketUrl;
    if (diff.nextValues.fotoUrl || diff.nextValues.ticketUrl) {
      appliedLabels.push('Media=Actualizada');
    }
  }

  return { payload, appliedLabels };
}
