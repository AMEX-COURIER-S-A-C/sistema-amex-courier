import { supabase } from '@/lib/supabase/client';
import { registrarAuditoria } from '@/lib/audit/logger';
import {
  HojaCotejo,
  ItemCotejo,
  TipoProcesoCotejo,
  TipoEstadoItemCotejo
} from '@/types';
import type { NewSheetItemRow, SheetTemplateMode } from '../types';

export interface SheetExtendedMeta {
  __amexMetaV1: true;
  desc?: string;
  templateMode?: SheetTemplateMode;
  extraCells?: Record<string, string>;
  colWidths?: Record<string, number>;
}

export function resolveSheetTemplateMode(
  tipoProceso?: TipoProcesoCotejo | string | null,
  metaMode?: SheetTemplateMode | null
): SheetTemplateMode {
  if (metaMode === 'BLANK' || metaMode === 'COTEJO' || metaMode === 'WR_LOOKUP') {
    return metaMode;
  }
  if (tipoProceso === 'OTRO') return 'BLANK';
  if (tipoProceso === 'AUDITORIA' || tipoProceso === 'INVENTARIO_ANAQUEL') return 'WR_LOOKUP';
  return 'COTEJO';
}

export function parseSheetMeta(
  rawDescripcion: string | null | undefined,
  tipoProceso?: TipoProcesoCotejo | string | null
): {
  description: string;
  templateMode: SheetTemplateMode;
  extraCells: Record<string, string>;
  colWidths: Record<string, number>;
} {
  if (!rawDescripcion) {
    return {
      description: '',
      templateMode: resolveSheetTemplateMode(tipoProceso),
      extraCells: {},
      colWidths: {}
    };
  }
  const trimmed = rawDescripcion.trim();
  if (trimmed.startsWith('{') && trimmed.includes('"__amexMetaV1"')) {
    try {
      const parsed = JSON.parse(trimmed) as SheetExtendedMeta;
      return {
        description: parsed.desc || 'Cotejo y pistoleo en tiempo real de bultos recibidos',
        templateMode: resolveSheetTemplateMode(tipoProceso, parsed.templateMode),
        extraCells: parsed.extraCells || {},
        colWidths: parsed.colWidths || {}
      };
    } catch {
      // Fallback a texto plano
    }
  }
  return {
    description: rawDescripcion,
    templateMode: resolveSheetTemplateMode(tipoProceso),
    extraCells: {},
    colWidths: {}
  };
}

export function serializeSheetMeta(
  description: string,
  extraCells: Record<string, string>,
  colWidths?: Record<string, number>,
  templateMode?: SheetTemplateMode
): string {
  const cleanExtra: Record<string, string> = {};
  Object.entries(extraCells || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      cleanExtra[k] = String(v);
    }
  });

  const hasExtra = Object.keys(cleanExtra).length > 0;
  const hasWidths = colWidths && Object.keys(colWidths).length > 0;

  if (!hasExtra && !hasWidths && !templateMode) {
    return description || 'Cotejo y pistoleo en tiempo real de bultos recibidos';
  }

  const payload: SheetExtendedMeta = {
    __amexMetaV1: true,
    desc: description || 'Cotejo y pistoleo en tiempo real de bultos recibidos',
    ...(templateMode ? { templateMode } : {}),
    extraCells: cleanExtra,
    ...(hasWidths ? { colWidths } : {})
  };
  return JSON.stringify(payload);
}

function mapHojaRow(h: any): HojaCotejo & {
  rawDescripcion?: string;
  templateMode?: SheetTemplateMode;
  extraCells?: Record<string, string>;
  colWidths?: Record<string, number>;
} {
  const parsedMeta = parseSheetMeta(h.descripcion, h.tipo_proceso);
  return {
    id: h.id,
    libroId: h.libro_id || null,
    nombreHoja: h.nombre_hoja || (h.libro_id ? h.titulo : 'Hoja 1'),
    titulo: h.titulo,
    descripcion: parsedMeta.description,
    rawDescripcion: h.descripcion || '',
    templateMode: parsedMeta.templateMode,
    extraCells: parsedMeta.extraCells,
    colWidths: parsedMeta.colWidths,
    tipoProceso: (h.tipo_proceso as TipoProcesoCotejo) || 'RECEPCION_LINCE',
    estado: h.estado || 'ACTIVA',
    sedeId: h.sede_id,
    creadoPor: h.creado_por || 'AMEX',
    creadoEn: h.creado_en,
    actualizadoEn: h.actualizado_en,
    totalItems: h.total_items ?? undefined,
    escaneadosCount: h.escaneados_count ?? undefined,
    noListadosCount: h.no_listados_count ?? undefined,
    eliminadoEn: h.eliminado_en || null,
    eliminadoPor: h.eliminado_por || null,
    eliminadoPorNombre: h.eliminado_por_nombre || null,
    motivoEliminacion: h.motivo_eliminacion || null
  };
}

export const sheetsService = {
  async fetchHojas(): Promise<HojaCotejo[]> {
    const { data, error } = await supabase
      .from('hojas_cotejo')
      .select('*')
      .is('eliminado_en', null)
      .order('actualizado_en', { ascending: false });

    if (error) {
      console.error('Error fetching hojas_cotejo:', error);
      throw error;
    }

    if (!data) return [];

    return data.map(mapHojaRow);
  },

  async fetchTrashedHojas(): Promise<HojaCotejo[]> {
    const { data, error } = await supabase
      .from('hojas_cotejo')
      .select('*')
      .not('eliminado_en', 'is', null)
      .order('eliminado_en', { ascending: false });

    if (error) {
      console.error('Error fetching trashed hojas_cotejo:', error);
      throw error;
    }

    if (!data) return [];

    return data.map(mapHojaRow);
  },

  async saveSheetExtraMeta(
    hojaId: string,
    description: string,
    extraCells: Record<string, string>,
    colWidths?: Record<string, number>,
    templateMode?: SheetTemplateMode
  ): Promise<void> {
    if (!hojaId) return;
    const serialized = serializeSheetMeta(description, extraCells, colWidths, templateMode);
    const { error } = await supabase
      .from('hojas_cotejo')
      .update({
        descripcion: serialized,
        actualizado_en: new Date().toISOString()
      })
      .eq('id', hojaId);
    if (error) {
      console.error('[sheetsService] Error guardando metadatos de celdas extra:', error);
    }
  },

  async fetchItems(hojaId: string): Promise<ItemCotejo[]> {
    if (!hojaId || typeof hojaId !== 'string') return [];

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(hojaId.trim());
    if (!isUuid) {
      console.warn('[sheetsService] fetchItems llamado con ID no-UUID:', hojaId);
      return [];
    }

    const allRows: Record<string, unknown>[] = [];
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('hojas_cotejo_items')
        .select('*')
        .eq('hoja_id', hojaId.trim())
        .order('orden', { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) {
        console.error('[sheetsService] Error fetching items:', error.message || error, error.details || '', error.code || '', 'hojaId:', hojaId);
        return allRows.length > 0 ? allRows.map(i => ({
          id: String(i.id),
          hojaId: String(i.hoja_id),
          codigoWr: String(i.codigo_wr || ''),
          tracking: String(i.tracking || ''),
          casillero: String(i.casillero || ''),
          consignatario: String(i.consignatario || ''),
          pesoKg: Number(i.peso_kg || 0),
          posicionEstante: String(i.posicion_estante || 'REC'),
          notas: String(i.notas || ''),
          estado: (i.estado as TipoEstadoItemCotejo) || 'PENDIENTE',
          escaneadoEn: (i.escaneado_en as string) || undefined,
          escaneadoPor: (i.escaneado_por as string) || undefined,
          vecesEscaneado: Number(i.veces_escaneado || 0),
          orden: Number(i.orden || 0),
          creadoEn: String(i.creado_en || ''),
          actualizadoEn: String(i.actualizado_en || ''),
        })) : [];
      }

      if (!data || data.length === 0) break;
      allRows.push(...(data as Record<string, unknown>[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }

    const data = allRows as Array<Record<string, unknown>>;

    return data.map(i => ({
      id: String(i.id),
      hojaId: String(i.hoja_id),
      codigoWr: String(i.codigo_wr || ''),
      tracking: String(i.tracking || ''),
      casillero: String(i.casillero || ''),
      consignatario: String(i.consignatario || ''),
      pesoKg: Number(i.peso_kg || 0),
      posicionEstante: String(i.posicion_estante || 'REC'),
      notas: String(i.notas || ''),
      estado: (i.estado as TipoEstadoItemCotejo) || 'PENDIENTE',
      escaneadoEn: (i.escaneado_en as string) || undefined,
      escaneadoPor: (i.escaneado_por as string) || undefined,
      vecesEscaneado: Number(i.veces_escaneado || 0),
      orden: Number(i.orden || 0),
      creadoEn: String(i.creado_en || ''),
      actualizadoEn: String(i.actualizado_en || '')
    }));
  },

  async updateSheetTitle(hojaId: string, titulo: string): Promise<void> {
    const { error } = await supabase
      .from('hojas_cotejo')
      .update({ titulo: titulo.trim(), actualizado_en: new Date().toISOString() })
      .eq('id', hojaId);
    if (error) throw error;
  },

  async updateSheetTabName(hojaId: string, nombreHoja: string): Promise<void> {
    const { error } = await supabase
      .from('hojas_cotejo')
      .update({ nombre_hoja: nombreHoja.trim(), actualizado_en: new Date().toISOString() })
      .eq('id', hojaId);
    if (error) throw error;
  },

  async createSheet(
    titulo: string,
    descripcion: string = 'Cotejo y pistoleo en tiempo real de bultos recibidos',
    tipoProceso: TipoProcesoCotejo = 'RECEPCION_LINCE',
    creadoPor: string = 'AMEX',
    libroId?: string | null,
    nombreHoja?: string | null,
    templateMode?: SheetTemplateMode
  ): Promise<(HojaCotejo & { templateMode?: SheetTemplateMode; extraCells?: Record<string, string> }) | null> {
    const defaultTabName = nombreHoja || (libroId ? titulo : 'Hoja 1');
    const resolvedMode = resolveSheetTemplateMode(tipoProceso, templateMode);
    const serializedDesc = serializeSheetMeta(descripcion, {}, undefined, resolvedMode);

    const { data, error } = await supabase
      .from('hojas_cotejo')
      .insert({
        titulo: titulo || 'AMEX WR',
        nombre_hoja: defaultTabName,
        descripcion: serializedDesc,
        tipo_proceso: tipoProceso,
        creado_por: creadoPor,
        libro_id: libroId || null
      })
      .select()
      .single();

    if (error) {
      console.error('Error creating sheet:', error);
      throw error;
    }

    if (!data) return null;

    const parsedMeta = parseSheetMeta(data.descripcion, data.tipo_proceso);

    return {
      id: data.id,
      libroId: data.libro_id || null,
      nombreHoja: data.nombre_hoja || defaultTabName,
      titulo: data.titulo,
      descripcion: parsedMeta.description,
      templateMode: parsedMeta.templateMode,
      extraCells: parsedMeta.extraCells,
      tipoProceso: (data.tipo_proceso as TipoProcesoCotejo) || 'RECEPCION_LINCE',
      estado: data.estado || 'ACTIVA',
      sedeId: data.sede_id,
      creadoPor: data.creado_por || 'AMEX',
      creadoEn: data.creado_en,
      actualizadoEn: data.actualizado_en
    };
  },

  async createSubSheet(
    libroId: string,
    nombreHoja: string,
    operatorName: string = 'AMEX',
    tipoProceso: TipoProcesoCotejo = 'RECEPCION_LINCE',
    templateMode?: SheetTemplateMode
  ): Promise<HojaCotejo | null> {
    return this.createSheet(
      nombreHoja,
      'Pestaña de hoja de cálculo',
      tipoProceso,
      operatorName,
      libroId,
      nombreHoja,
      templateMode
    );
  },

  /**
   * Eliminación lógica (Soft Delete): mueve la hoja/libro (y sus pestañas activas)
   * a la Papelera en una sola operación atómica, conservando intacto `hojas_cotejo_items`.
   */
  async deleteSheet(
    hojaId: string,
    operatorName?: string,
    motivo?: string,
    meta?: { titulo?: string; libroId?: string | null; nowIso?: string }
  ): Promise<{ eliminadoEn: string; eliminadoPorNombre: string }> {
    const nowIso = meta?.nowIso || new Date().toISOString();

    // Usar getSession() (local, 0ms) en lugar de getUser() (llamada HTTP de ~1s a /auth/v1/user)
    let userId: string | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData?.session?.user?.id || null;
    } catch {
      userId = null;
    }

    const finalOperator = operatorName || 'AMEX';
    const finalMotivo = motivo || 'Movido a la papelera desde AMEX Excel';

    const patch = {
      eliminado_en: nowIso,
      eliminado_por: userId,
      eliminado_por_nombre: finalOperator,
      motivo_eliminacion: finalMotivo
    };

    const isSubSheet = Boolean(meta?.libroId);
    const updateQuery = isSubSheet
      ? supabase
          .from('hojas_cotejo')
          .update(patch)
          .eq('id', hojaId)
          .is('eliminado_en', null)
      : supabase
          .from('hojas_cotejo')
          .update(patch)
          .or(`id.eq.${hojaId},libro_id.eq.${hojaId}`)
          .is('eliminado_en', null);

    const { error } = await updateQuery;
    if (error) throw error;

    void registrarAuditoria({
      modulo: 'AMEX_EXCEL',
      accion: 'ELIMINAR_SOFT',
      registroId: hojaId,
      detalles: `Hoja "${meta?.titulo || hojaId}" movida a la papelera por ${finalOperator}. Motivo: ${finalMotivo}`,
      valoresAnteriores: { id: hojaId, eliminado_en: null },
      valoresNuevos: { id: hojaId, ...patch }
    });

    return { eliminadoEn: nowIso, eliminadoPorNombre: finalOperator };
  },

  /**
   * Restaura una hoja o libro desde la Papelera (conservando todos sus ítems).
   * Si se restaura un libro raíz, también restaura las pestañas que se eliminaron junto con él.
   * Si se restaura una pestaña cuyo libro padre está en la papelera, también restaura el libro padre.
   */
  async restoreSheet(
    hojaId: string,
    meta?: { titulo?: string; libroId?: string | null; eliminadoEn?: string | null; nowIso?: string }
  ): Promise<void> {
    const nowIso = meta?.nowIso || new Date().toISOString();

    let titulo = meta?.titulo;
    let libroId = meta?.libroId;
    let eliminadoEn = meta?.eliminadoEn;

    if (libroId === undefined || eliminadoEn === undefined) {
      const { data: target, error: fetchErr } = await supabase
        .from('hojas_cotejo')
        .select('id, titulo, libro_id, eliminado_en')
        .eq('id', hojaId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!target) return;
      titulo = target.titulo;
      libroId = target.libro_id;
      eliminadoEn = target.eliminado_en;
    }

    const restorePatch = {
      eliminado_en: null,
      eliminado_por: null,
      eliminado_por_nombre: null,
      motivo_eliminacion: null,
      actualizado_en: nowIso
    };

    const requests: Array<PromiseLike<{ error: any }>> = [
      supabase.from('hojas_cotejo').update(restorePatch).eq('id', hojaId)
    ];

    if (libroId) {
      // Si es pestaña y su libro padre está en la papelera, restaurar también el padre en paralelo
      requests.push(
        supabase
          .from('hojas_cotejo')
          .update(restorePatch)
          .eq('id', libroId)
          .not('eliminado_en', 'is', null)
      );
    } else if (eliminadoEn) {
      // Si es libro raíz, restaurar en paralelo las pestañas eliminadas junto con él
      requests.push(
        supabase
          .from('hojas_cotejo')
          .update(restorePatch)
          .eq('libro_id', hojaId)
          .eq('eliminado_en', eliminadoEn)
      );
    }

    const results = await Promise.all(requests);
    const primaryErr = results[0]?.error;
    if (primaryErr) throw primaryErr;
    if (results[1]?.error) {
      console.error('[sheetsService] Error sincronizando libro/sub-hojas al restaurar:', results[1].error);
    }

    void registrarAuditoria({
      modulo: 'AMEX_EXCEL',
      accion: 'RESTAURAR',
      registroId: hojaId,
      detalles: `Hoja "${titulo || hojaId}" restaurada desde la papelera.`,
      valoresAnteriores: { id: hojaId, eliminado_en: eliminadoEn || null },
      valoresNuevos: { id: hojaId, eliminado_en: null }
    });
  },

  /**
   * Eliminación física definitiva: SOLO permitida para hojas que ya están en la papelera.
   * Aprovecha ON DELETE CASCADE en `hojas_cotejo_items` y `hojas_cotejo(libro_id)` para hacerlo en 1 sola consulta.
   */
  async permanentlyDeleteSheet(
    hojaId: string,
    meta?: { titulo?: string; eliminadoEn?: string | null }
  ): Promise<void> {
    const { data: deletedRows, error } = await supabase
      .from('hojas_cotejo')
      .delete()
      .eq('id', hojaId)
      .not('eliminado_en', 'is', null)
      .select('id, titulo, eliminado_en');

    if (error) throw error;
    if (!deletedRows || deletedRows.length === 0) {
      throw new Error('Solo se pueden eliminar definitivamente hojas que ya están en la papelera.');
    }

    const deleted = deletedRows[0];
    void registrarAuditoria({
      modulo: 'AMEX_EXCEL',
      accion: 'ELIMINAR_SOFT',
      registroId: hojaId,
      detalles: `ELIMINACIÓN DEFINITIVA desde Papelera de "${deleted.titulo || meta?.titulo || hojaId}".`,
      valoresAnteriores: {
        id: hojaId,
        titulo: deleted.titulo || meta?.titulo || hojaId,
        eliminado_en: deleted.eliminado_en || meta?.eliminadoEn || null
      },
      valoresNuevos: { eliminado_definitivamente: true }
    });
  },

  async duplicateSheet(hojaId: string, operatorName: string, originalSheet: HojaCotejo): Promise<HojaCotejo | null> {
    const isSubSheet = !!originalSheet.libroId;
    const title = isSubSheet
      ? `${originalSheet.nombreHoja || originalSheet.titulo} (Copia)`
      : `${originalSheet.titulo} (Copia)`;
    const tabName = isSubSheet
      ? `${originalSheet.nombreHoja || originalSheet.titulo} (Copia)`
      : 'Hoja 1';

    const originalMeta = originalSheet as HojaCotejo & {
      rawDescripcion?: string;
      templateMode?: SheetTemplateMode;
      extraCells?: Record<string, string>;
    };
    const resolvedMode = resolveSheetTemplateMode(originalSheet.tipoProceso, originalMeta.templateMode);

    const newSheet = await this.createSheet(
      title,
      originalSheet.descripcion,
      originalSheet.tipoProceso,
      operatorName,
      originalSheet.libroId || null,
      tabName,
      resolvedMode
    );

    if (!newSheet) return null;

    if (originalMeta.extraCells && Object.keys(originalMeta.extraCells).length > 0) {
      await this.saveSheetExtraMeta(
        newSheet.id,
        originalSheet.descripcion || '',
        originalMeta.extraCells,
        undefined,
        resolvedMode
      );
      newSheet.extraCells = { ...originalMeta.extraCells };
    }

    const originalItems: Array<Record<string, unknown>> = [];
    let dupFrom = 0;
    while (true) {
      const { data: batch, error: dupErr } = await supabase
        .from('hojas_cotejo_items')
        .select('*')
        .eq('hoja_id', hojaId)
        .order('orden', { ascending: true })
        .range(dupFrom, dupFrom + 999);
      if (dupErr) throw dupErr;
      if (!batch || batch.length === 0) break;
      originalItems.push(...(batch as Array<Record<string, unknown>>));
      if (batch.length < 1000) break;
      dupFrom += 1000;
    }

    if (originalItems.length > 0) {
      const cloned = originalItems.map(it => ({
        hoja_id: newSheet.id,
        codigo_wr: it.codigo_wr,
        casillero: it.casillero,
        consignatario: it.consignatario,
        tracking: it.tracking,
        peso_kg: it.peso_kg,
        posicion_estante: it.posicion_estante,
        notas: it.notas,
        estado: it.estado,
        escaneado_en: it.escaneado_en,
        escaneado_por: it.escaneado_por,
        veces_escaneado: it.veces_escaneado,
        orden: it.orden
      }));
      for (let i = 0; i < cloned.length; i += 500) {
        const { error: insErr } = await supabase.from('hojas_cotejo_items').insert(cloned.slice(i, i + 500));
        if (insErr) throw insErr;
      }
    }

    return newSheet;
  },

  async insertItems(rows: NewSheetItemRow[]): Promise<unknown[]> {
    const { data, error } = await supabase.from('hojas_cotejo_items').insert(rows).select();
    if (error) throw error;
    return data || [];
  },

  async updateItem(itemId: string, patch: Record<string, unknown>): Promise<void> {
    const { error } = await supabase
      .from('hojas_cotejo_items')
      .update(patch)
      .eq('id', itemId);
    if (error) throw error;
  },

  /**
   * Guarda un snapshot recuperable en `papelera_lotes_datos` antes de borrar filas
   * dentro de una hoja abierta de AMEX Excel (`hojas_cotejo_items`).
   */
  async snapshotAndDeleteItems(
    hojaId: string,
    itemIds: string[],
    meta?: { titulo?: string; operatorName?: string; motivo?: string }
  ): Promise<string | null> {
    if (!itemIds || itemIds.length === 0) return null;

    let snapshotId: string | null = null;
    try {
      const { data: rowsToBackup } = await supabase
        .from('hojas_cotejo_items')
        .select('*')
        .in('id', itemIds);

      if (rowsToBackup && rowsToBackup.length > 0) {
        let userId: string | null = null;
        let userEmail: string | null = null;
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          userId = sessionData?.session?.user?.id || null;
          userEmail = sessionData?.session?.user?.email || null;
        } catch {
          // continuar sin bloquear
        }

        const sampleCodes = rowsToBackup
          .map(r => String(r.codigo_wr || r.tracking || '').trim())
          .filter(Boolean)
          .slice(0, 12);

        const { data: snap } = await supabase
          .from('papelera_lotes_datos')
          .insert({
            modulo: 'AMEX_EXCEL',
            tabla_origen: 'hojas_cotejo_items',
            contenedor_id: hojaId,
            contenedor_titulo: meta?.titulo || 'Hoja de Cotejo',
            cantidad_filas: rowsToBackup.length,
            muestra_codigos: sampleCodes,
            filas_snapshot: rowsToBackup,
            eliminado_por: userId,
            eliminado_por_nombre: meta?.operatorName || 'Operador AMEX',
            usuario_email: userEmail,
            motivo: meta?.motivo || 'Filas eliminadas dentro de AMEX Excel'
          })
          .select('id')
          .single();

        snapshotId = snap?.id || null;
      }
    } catch (snapErr) {
      console.warn('[sheetsService] No se pudo crear snapshot previo al borrado:', snapErr);
    }

    const { error } = await supabase
      .from('hojas_cotejo_items')
      .delete()
      .in('id', itemIds);
    if (error) throw error;
    return snapshotId;
  },

  async snapshotAndClearAllItems(
    hojaId: string,
    meta?: { titulo?: string; operatorName?: string; motivo?: string }
  ): Promise<string | null> {
    if (!hojaId) return null;
    let snapshotId: string | null = null;
    try {
      const rowsToBackup: Array<Record<string, unknown>> = [];
      let snapFrom = 0;
      while (true) {
        const { data: snapBatch, error: snapReadErr } = await supabase
          .from('hojas_cotejo_items')
          .select('*')
          .eq('hoja_id', hojaId)
          .order('orden', { ascending: true })
          .range(snapFrom, snapFrom + 999);
        if (snapReadErr) throw snapReadErr;
        if (!snapBatch || snapBatch.length === 0) break;
        rowsToBackup.push(...(snapBatch as Array<Record<string, unknown>>));
        if (snapBatch.length < 1000) break;
        snapFrom += 1000;
      }

      if (rowsToBackup.length > 0) {
        let userId: string | null = null;
        let userEmail: string | null = null;
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          userId = sessionData?.session?.user?.id || null;
          userEmail = sessionData?.session?.user?.email || null;
        } catch {
          // continuar sin bloquear
        }

        const sampleCodes = rowsToBackup
          .map(r => String(r.codigo_wr || r.tracking || '').trim())
          .filter(Boolean)
          .slice(0, 12);

        const { data: snap } = await supabase
          .from('papelera_lotes_datos')
          .insert({
            modulo: 'AMEX_EXCEL',
            tabla_origen: 'hojas_cotejo_items',
            contenedor_id: hojaId,
            contenedor_titulo: meta?.titulo || 'Hoja WR Lookup',
            cantidad_filas: rowsToBackup.length,
            muestra_codigos: sampleCodes,
            filas_snapshot: rowsToBackup,
            eliminado_por: userId,
            eliminado_por_nombre: meta?.operatorName || 'Operador AMEX',
            usuario_email: userEmail,
            motivo: meta?.motivo || 'Limpieza completa de filas en AMEX Excel'
          })
          .select('id')
          .single();

        snapshotId = snap?.id || null;
      }
    } catch (snapErr) {
      console.warn('[sheetsService] No se pudo crear snapshot previo a limpieza:', snapErr);
    }

    const { error } = await supabase
      .from('hojas_cotejo_items')
      .delete()
      .eq('hoja_id', hojaId);
    if (error) throw error;
    return snapshotId;
  },

  async deleteItems(itemIds: string[], meta?: { hojaId?: string; titulo?: string; operatorName?: string }): Promise<void> {
    if (!itemIds || itemIds.length === 0) return;
    if (meta?.hojaId) {
      await this.snapshotAndDeleteItems(meta.hojaId, itemIds, meta);
      return;
    }
    // Respaldar aunque no se pase hojaId
    let resolvedHojaId = '';
    try {
      const { data: firstRow } = await supabase
        .from('hojas_cotejo_items')
        .select('hoja_id')
        .in('id', itemIds.slice(0, 1))
        .maybeSingle();
      resolvedHojaId = firstRow?.hoja_id || '';
    } catch {
      resolvedHojaId = '';
    }
    if (resolvedHojaId) {
      await this.snapshotAndDeleteItems(resolvedHojaId, itemIds, meta);
      return;
    }
    const { error } = await supabase
      .from('hojas_cotejo_items')
      .delete()
      .in('id', itemIds);
    if (error) throw error;
  },

  async resetScans(hojaId: string): Promise<void> {
    const { error } = await supabase
      .from('hojas_cotejo_items')
      .update({
        estado: 'PENDIENTE',
        tracking: null,
        notas: null,
        escaneado_en: null,
        escaneado_por: null,
        veces_escaneado: 0,
        actualizado_en: new Date().toISOString()
      })
      .eq('hoja_id', hojaId);
    if (error) throw error;
  },

  async clearScanAtRow(itemId: string): Promise<void> {
    const { error } = await supabase
      .from('hojas_cotejo_items')
      .update({
        tracking: null,
        notas: null,
        estado: 'PENDIENTE',
        escaneado_en: null,
        escaneado_por: null,
        veces_escaneado: 0,
        actualizado_en: new Date().toISOString()
      })
      .eq('id', itemId);
    if (error) throw error;
  },

  async syncScannedToMainPackages(scannedItems: ItemCotejo[]): Promise<number> {
    let updatedCount = 0;
    for (const item of scannedItems) {
      const codeToSync = (item.codigoWr || item.tracking || '').trim();
      if (!codeToSync) continue;
      // Escudo anti-chancado: nunca revertir paquetes ya entregados ni eliminados
      const { data, error } = await supabase
        .from('paquetes')
        .update({
          ubicacion_actual: 'AmexLince',
          posicion_estante: item.posicionEstante || 'OFI',
          estado_amex: 'en_almacen',
          actualizado_en: new Date().toISOString()
        })
        .eq('numero_recibo_bodega', codeToSync)
        .is('eliminado_en', null)
        .neq('estado_amex', 'entregado')
        .select('id');

      if (!error && Array.isArray(data) && data.length > 0) {
        updatedCount += data.length;
      }
    }
    return updatedCount;
  }
};
