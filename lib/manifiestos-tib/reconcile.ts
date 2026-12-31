export interface ManifestHeaderLike {
  fecha_vuelo?: string;
  cliente?: string;
  modalidad?: string;
  guias_declaradas?: number | string | null;
  paquetes_declarados?: number | string | null;
}

export interface ManifestRowLike {
  guia?: string | null;
  wrs?: string[] | null;
  observacion?: string | null;
  pagina?: number;
  dudoso?: boolean;
}

export interface ManifestCuadreResult {
  cuadre_perfecto: boolean;
  status_code: 'CUADRE_PERFECTO' | 'DESCUADRE';
  mensaje: string;
  sin_guias: boolean;
  totales: {
    guias_declaradas: number;
    guias_extraidas: number;
    diferencia_guias: number;
    paquetes_declarados: number;
    paquetes_extraidos: number;
    diferencia_paquetes: number;
  };
  auditoria: {
    total_guias_con_multiples_paquetes: number;
    guias_multi_paquete: Array<{ guia: string; cantidad: number; wrs: string[] }>;
    total_guias_sin_paquete: number;
    guias_sin_paquete: Array<{ guia: string; observacion: string }>;
  };
}

/**
 * Normaliza y agrupa filas extraídas de un manifiesto TIB:
 * - Si el manifiesto usa Guía AMX, unifica en una sola fila todas las líneas que comparten
 *   la misma Guía AMX (combinando sus códigos WR asociados) y adjunta líneas de continuación
 *   sin Guía AMX a la Guía AMX inmediatamente anterior.
 * - Si es un manifiesto "solo WRs" (sin guías), conserva cada paquete en su propia fila.
 */
export function normalizeAndGroupManifestRows<T extends ManifestRowLike>(
  encabezado: ManifestHeaderLike,
  filas: ReadonlyArray<T>
): T[] {
  const guiasDeclaradas = Math.max(0, Number(encabezado.guias_declaradas || 0) || 0);
  const paquetesDeclarados = Math.max(0, Number(encabezado.paquetes_declarados || 0) || 0);

  let rawFilasConGuia = 0;
  for (const f of filas) {
    if (String(f.guia || '').trim()) {
      rawFilasConGuia++;
    }
  }

  const sinGuias = guiasDeclaradas === 0 && rawFilasConGuia === 0 && paquetesDeclarados > 0;
  const shouldGroupByGuia = !sinGuias && (guiasDeclaradas > 0 || rawFilasConGuia > 0);

  const grouped = new Map<string, T>();
  let lastSeenGuia = '';

  filas.forEach((f, idx) => {
    const rawGuia = String(f.guia || '').trim().toUpperCase();
    const observacion = String(f.observacion || '').trim();
    const wrs = Array.isArray(f.wrs)
      ? f.wrs.map((w) => String(w || '').trim().toUpperCase()).filter(Boolean)
      : [];

    if (!rawGuia && wrs.length === 0 && !observacion) {
      return;
    }

    let resolvedGuia = rawGuia;
    if (shouldGroupByGuia) {
      if (rawGuia) {
        lastSeenGuia = rawGuia;
      } else if (lastSeenGuia && wrs.length > 0) {
        resolvedGuia = lastSeenGuia;
      }
    }

    const groupKey =
      shouldGroupByGuia && resolvedGuia
        ? `GUIA::${resolvedGuia}`
        : `ROW::${idx}`;

    const existing = grouped.get(groupKey);
    if (!existing) {
      const uniqueWrs: string[] = [];
      for (const wr of wrs) {
        if (!uniqueWrs.includes(wr)) uniqueWrs.push(wr);
      }
      grouped.set(groupKey, {
        ...f,
        guia: resolvedGuia,
        wrs: uniqueWrs,
        observacion,
      });
    } else {
      const mergedWrs = Array.isArray(existing.wrs) ? [...existing.wrs] : [];
      for (const wr of wrs) {
        if (!mergedWrs.includes(wr)) mergedWrs.push(wr);
      }
      const existingObs = String(existing.observacion || '').trim();
      const mergedObs =
        observacion && existingObs
          ? existingObs.includes(observacion)
            ? existingObs
            : `${existingObs} · ${observacion}`
          : existingObs || observacion;

      grouped.set(groupKey, {
        ...existing,
        wrs: mergedWrs,
        observacion: mergedObs,
        dudoso: Boolean(existing.dudoso || f.dudoso),
      });
    }
  });

  return Array.from(grouped.values());
}

/**
 * Reconcilia matemáticamente un manifiesto TIB (con columna GUIA o en formato solo-WRs).
 */
export function reconcileManifestCuadre(
  encabezado: ManifestHeaderLike,
  rawFilas: ManifestRowLike[],
  options?: { engineSuffix?: string }
): ManifestCuadreResult {
  const guiasDeclaradas = Math.max(0, Number(encabezado.guias_declaradas || 0) || 0);
  const paquetesDeclarados = Math.max(0, Number(encabezado.paquetes_declarados || 0) || 0);
  const filas = normalizeAndGroupManifestRows(encabezado, rawFilas);

  let totalWrsExtraidos = 0;
  let filasConGuia = 0;
  const guiasMultiPaquete: Array<{ guia: string; cantidad: number; wrs: string[] }> = [];
  const guiasSinPaquete: Array<{ guia: string; observacion: string }> = [];

  for (const f of filas) {
    const guia = String(f.guia || '').trim();
    const observacion = String(f.observacion || '').trim();
    const wrs = Array.isArray(f.wrs) ? f.wrs.filter(Boolean) : [];

    if (guia) {
      filasConGuia++;
    }

    totalWrsExtraidos += wrs.length;

    if (wrs.length > 1) {
      guiasMultiPaquete.push({ guia: guia || 'SIN_GUIA', cantidad: wrs.length, wrs });
    } else if (wrs.length === 0) {
      guiasSinPaquete.push({ guia: guia || 'SIN_GUIA', observacion });
    }
  }

  // Manifiesto sin columna GUIA (ej. entrega por paquetes/WRs donde # GUIAS viene en blanco)
  const sinGuias = guiasDeclaradas === 0 && filasConGuia === 0 && paquetesDeclarados > 0;

  const totalGuiasExtraidas = sinGuias ? 0 : filas.length;
  const difGuias = sinGuias ? 0 : totalGuiasExtraidas - guiasDeclaradas;
  const difPaquetes = totalWrsExtraidos - paquetesDeclarados;

  const cuadrePerfecto = sinGuias
    ? paquetesDeclarados > 0 && difPaquetes === 0
    : guiasDeclaradas > 0 && difGuias === 0 && difPaquetes === 0;

  const suffix = options?.engineSuffix ? ` ${options.engineSuffix}` : '';

  let mensaje: string;
  if (sinGuias) {
    mensaje = cuadrePerfecto
      ? `✓ Cuadre Perfecto (Solo WRs): 100% de coincidencia (${totalWrsExtraidos}/${paquetesDeclarados} Paquetes)${suffix}.`
      : `⚠️ Descuadre detectado (Solo WRs): Paquetes (${totalWrsExtraidos}/${paquetesDeclarados})`;
  } else {
    mensaje = cuadrePerfecto
      ? `✓ Cuadre Perfecto: 100% de coincidencia (${totalGuiasExtraidas} Guías / ${totalWrsExtraidos} Paquetes)${suffix}.`
      : `⚠️ Descuadre detectado: Guías (${totalGuiasExtraidas}/${guiasDeclaradas}) • Paquetes (${totalWrsExtraidos}/${paquetesDeclarados})`;
  }

  return {
    cuadre_perfecto: cuadrePerfecto,
    status_code: cuadrePerfecto ? 'CUADRE_PERFECTO' : 'DESCUADRE',
    mensaje,
    sin_guias: sinGuias,
    totales: {
      guias_declaradas: guiasDeclaradas,
      guias_extraidas: totalGuiasExtraidas,
      diferencia_guias: difGuias,
      paquetes_declarados: paquetesDeclarados,
      paquetes_extraidos: totalWrsExtraidos,
      diferencia_paquetes: difPaquetes,
    },
    auditoria: {
      total_guias_con_multiples_paquetes: guiasMultiPaquete.length,
      guias_multi_paquete: guiasMultiPaquete,
      total_guias_sin_paquete: guiasSinPaquete.length,
      guias_sin_paquete: guiasSinPaquete,
    },
  };
}

export interface RawManifestDetailRow {
  numero_guia_amx?: string | null;
  numero_wr?: string | null;
  observacion?: string | null;
  fila_index?: number | null;
}

export interface GroupedManifestDetailRow {
  guia: string;
  wrs: string[];
  observacion: string;
  fila_index: number;
}

/**
 * Agrupa detalles planos de `manifiestos_tib_detalles` para visualización y auditoría:
 * - Descarta filas completamente vacías heredadas (`guia === ''`, `SIN_WR`, sin observación).
 * - Cuando `numero_guia_amx` viene vacío (manifiesto solo-WRs), agrupa por `fila_index`
 *   para no colapsar todos los paquetes en una sola fila falsa.
 * - Calcula `totalWrs` contando únicamente WRs reales (excluyendo `SIN_WR`).
 */
export function groupManifestDetailRows(rawDetalles: RawManifestDetailRow[]): {
  filas: GroupedManifestDetailRow[];
  totalWrs: number;
  totalGuiasConCodigo: number;
  sinGuias: boolean;
} {
  const agrupadoMap = new Map<string, GroupedManifestDetailRow>();

  rawDetalles.forEach((row, idx) => {
    const guia = String(row.numero_guia_amx || '').trim();
    const wrRaw = String(row.numero_wr || '').trim();
    const hasRealWr = Boolean(wrRaw && wrRaw !== 'SIN_WR');
    const observacion = String(row.observacion || '').trim();
    const filaIndex = typeof row.fila_index === 'number' && row.fila_index > 0 ? row.fila_index : idx + 1;

    // Ignorar filas completamente en blanco que hayan quedado guardadas como SIN_WR
    if (!guia && !hasRealWr && !observacion) {
      return;
    }

    const groupKey = guia ? `GUIA::${guia}` : `ROW::${filaIndex}`;

    if (!agrupadoMap.has(groupKey)) {
      agrupadoMap.set(groupKey, {
        guia,
        wrs: hasRealWr ? [wrRaw] : [],
        observacion,
        fila_index: filaIndex,
      });
    } else {
      const existing = agrupadoMap.get(groupKey)!;
      if (hasRealWr && !existing.wrs.includes(wrRaw)) {
        existing.wrs.push(wrRaw);
      }
      if (!existing.observacion && observacion) {
        existing.observacion = observacion;
      }
    }
  });

  const filas = Array.from(agrupadoMap.values()).sort((a, b) => a.fila_index - b.fila_index);
  const totalWrs = filas.reduce((acc, f) => acc + f.wrs.length, 0);
  const totalGuiasConCodigo = filas.filter((f) => Boolean(f.guia)).length;
  const sinGuias = filas.length > 0 && totalGuiasConCodigo === 0;

  return { filas, totalWrs, totalGuiasConCodigo, sinGuias };
}
