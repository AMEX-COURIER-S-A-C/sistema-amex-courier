import { normalizeInstructivoWrToken } from '@/features/cobros/services/wr-matching';
import type { SheetRow, SheetTemplateMode } from '../types';
import { splitManifestCodes } from './codeFormatters';

export type CotejoExtractionCategory = 'correctos' | 'faltantes' | 'no_encontrados';

export interface ExtractedWrEntry {
  wr: string;
  cliente: string;
  rowIndex: number;
}

export interface ClientOptionSummary {
  nombre: string;
  count: number;
}

export interface CotejoExtractionResult {
  correctos: ExtractedWrEntry[];
  faltantes: ExtractedWrEntry[];
  noEncontrados: ExtractedWrEntry[];
}

function normalizeExtractedWr(raw: string): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  return normalizeInstructivoWrToken(clean);
}

function resolveClientLabel(rawName: string | undefined | null): string {
  const clean = String(rawName || '').trim();
  if (!clean || clean === '[NOMBRE]') return 'SIN CLIENTE';
  return clean;
}

/**
 * Extrae y clasifica los códigos WR desde las filas activas de Amex Excel:
 * - correctos: WRs del manifiesto (Col B) ya cotejados/marcados en verde
 * - faltantes: WRs del manifiesto (Col B) pendientes de escanear
 * - noEncontrados: códigos escaneados en Col D que no pertenecen al manifiesto
 *
 * Separa celdas multi-WR en entradas individuales, normaliza al estándar WR000XXXXXX
 * y deduplica por categoría preservando el orden de aparición.
 */
export function extractCotejoWrs(params: {
  sheetRows: SheetRow[];
  inheritedConsignees?: Map<string, string>;
  templateMode?: SheetTemplateMode;
}): CotejoExtractionResult {
  const { sheetRows, inheritedConsignees, templateMode = 'COTEJO' } = params;

  const correctos: ExtractedWrEntry[] = [];
  const faltantes: ExtractedWrEntry[] = [];
  const noEncontrados: ExtractedWrEntry[] = [];

  if (templateMode === 'BLANK' || !Array.isArray(sheetRows) || sheetRows.length === 0) {
    return { correctos, faltantes, noEncontrados };
  }

  const seenCorrectos = new Set<string>();
  const seenFaltantes = new Set<string>();
  const seenNoEncontrados = new Set<string>();

  if (templateMode === 'WR_LOOKUP') {
    sheetRows.forEach((row, idx) => {
      if (!row.codigoWarehouse) return;
      const tokens = splitManifestCodes(row.codigoWarehouse);
      const cliente = resolveClientLabel(row.nombre);

      for (const token of tokens) {
        const wr = normalizeExtractedWr(token);
        if (!wr) continue;

        if (row.estado === 'ENCONTRADO') {
          if (!seenCorrectos.has(wr)) {
            seenCorrectos.add(wr);
            correctos.push({ wr, cliente, rowIndex: idx + 2 });
          }
        } else if (row.estado === 'NO ENCONTRADO') {
          if (!seenNoEncontrados.has(wr)) {
            seenNoEncontrados.add(wr);
            noEncontrados.push({ wr, cliente: 'NO REGISTRADO', rowIndex: idx + 2 });
          }
        }
      }
    });

    return { correctos, faltantes, noEncontrados };
  }

  // Modo COTEJO
  sheetRows.forEach((row, idx) => {
    const rawIdx = typeof row.rawIndex === 'number' ? row.rawIndex : idx;
    const mapKey = row.itemRef?.id || `idx-${rawIdx}`;
    const inheritedName = inheritedConsignees?.get(mapKey) || row.nombre;
    const cliente = resolveClientLabel(inheritedName);

    // 1. Filas del manifiesto (Columna B): Correctos vs Faltantes
    if (row.codigoWarehouse && row.codigoWarehouse.trim()) {
      const tokens = splitManifestCodes(row.codigoWarehouse);
      for (const token of tokens) {
        const wr = normalizeExtractedWr(token);
        if (!wr) continue;

        if (row.isManifestFound) {
          if (!seenCorrectos.has(wr)) {
            seenCorrectos.add(wr);
            correctos.push({ wr, cliente, rowIndex: idx + 2 });
          }
        } else {
          if (!seenFaltantes.has(wr)) {
            seenFaltantes.add(wr);
            faltantes.push({ wr, cliente, rowIndex: idx + 2 });
          }
        }
      }
    }

    // 2. Códigos escaneados en Columna D que resultaron NO ENCONTRADO
    if (row.codigoEscaneado && row.estado === 'NO ENCONTRADO') {
      const wr = normalizeExtractedWr(row.codigoEscaneado);
      if (wr && !seenNoEncontrados.has(wr)) {
        seenNoEncontrados.add(wr);
        noEncontrados.push({ wr, cliente: 'NO ASIGNADO', rowIndex: idx + 2 });
      }
    }
  });

  return { correctos, faltantes, noEncontrados };
}

/**
 * Construye la lista de clientes disponibles (con su conteo) para el filtro del modal.
 */
export function getClientOptionsForEntries(entries: ExtractedWrEntry[]): ClientOptionSummary[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = entry.cliente || 'SIN CLIENTE';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([nombre, count]) => ({ nombre, count }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

export function filterExtractedWrsByCliente(
  entries: ExtractedWrEntry[],
  clienteFilter: string
): ExtractedWrEntry[] {
  if (!clienteFilter || clienteFilter === 'ALL') return entries;
  return entries.filter((e) => e.cliente === clienteFilter);
}

/**
 * Formato 1: Solo códigos WR, uno por línea (listo para Formato de Entrega / Cobros / WhatsApp).
 */
export function formatExtractedWrsPlain(entries: ExtractedWrEntry[]): string {
  return entries.map((e) => e.wr).join('\n');
}

/**
 * Formato 2: TSV con Nombre + WR (listo para pegar directo en 2 columnas de Excel/Sheets).
 */
export function formatExtractedWrsWithClient(entries: ExtractedWrEntry[]): string {
  return entries.map((e) => `${e.cliente}\t${e.wr}`).join('\n');
}
