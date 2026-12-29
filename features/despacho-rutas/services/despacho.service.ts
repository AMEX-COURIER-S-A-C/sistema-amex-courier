import { supabase } from '@/lib/supabase/client';
import {
  ActualizarRutaInput,
  CrearParadaInput,
  CrearRutaInput,
  DespachoParada,
  DespachoRuta,
  DespachoRutaConParadas,
  EstadoParada,
  MetodoCobroParada,
  MonedaCobro,
  ParadaReprogramableItem
} from '@/types/despacho';
import { normalizePhoneNumber } from '@/lib/utils/phoneUtils';
import {
  calcularResumenCobros,
  getLimaDateString,
  HistorialParadaMinima,
  splitWrBultosSnapshot
} from '../utils/despachoHelpers';

export interface ActualizarEstadoParadaOptions {
  motivo?: string;
  metodoCobro?: MetodoCobroParada | null;
}

export class DespachoService {
  /**
   * Obtiene todas las rutas ordenadas por fecha reciente,
   * incluyendo resumen de incidencias y cuadre de cobros por ruta.
   */
  async getRutas(fecha?: string): Promise<DespachoRuta[]> {
    let query = supabase
      .from('despachos_rutas')
      .select('*')
      .is('eliminado_en', null)
      .order('creado_en', { ascending: false });

    if (fecha) {
      query = query.eq('fecha_despacho', fecha);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error al obtener rutas:', error);
      throw error;
    }

    const rows = data || [];
    if (rows.length === 0) return [];

    // Cargar resumen ligero de paradas en bloques de 80 rutas con paginación .range() (evita tope de 1,000 filas)
    const rutaIds = rows.map(r => r.id);
    const byRuta = new Map<string, Array<{
      estado: string;
      montoCobro: number;
      monedaCobro: MonedaCobro;
      metodoCobro: MetodoCobroParada | null;
    }>>();

    const ID_CHUNK_SIZE = 80;
    const PAGE_SIZE = 1000;
    for (let i = 0; i < rutaIds.length; i += ID_CHUNK_SIZE) {
      const idChunk = rutaIds.slice(i, i + ID_CHUNK_SIZE);
      let from = 0;
      while (true) {
        const { data: paradasSummary, error: summaryErr } = await supabase
          .from('despacho_paradas')
          .select('id, ruta_id, estado, monto_cobro, moneda_cobro, metodo_cobro')
          .in('ruta_id', idChunk)
          .range(from, from + PAGE_SIZE - 1);

        if (summaryErr) {
          console.error('Error al obtener resumen de paradas:', summaryErr);
          throw summaryErr;
        }
        if (!paradasSummary || paradasSummary.length === 0) break;

        for (const p of paradasSummary) {
          const list = byRuta.get(p.ruta_id) || [];
          list.push({
            estado: p.estado,
            montoCobro: Number(p.monto_cobro) || 0,
            monedaCobro: (p.moneda_cobro === 'USD' ? 'USD' : 'PEN'),
            metodoCobro: (p.metodo_cobro as MetodoCobroParada | null) || null
          });
          byRuta.set(p.ruta_id, list);
        }

        if (paradasSummary.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
    }

    return rows.map(r => {
      const ruta = this.mapRutaDbToDomain(r);
      const stops = byRuta.get(ruta.id) || [];
      const paradasProblema = stops.filter(
        s => s.estado === 'NO_ENTREGADO' || s.estado === 'REPROGRAMADO'
      ).length;
      const paradasEnCamino = stops.filter(s => s.estado === 'EN_CAMINO').length;
      const resumenCobros = calcularResumenCobros(stops);

      return {
        ...ruta,
        paradasProblema,
        paradasEnCamino,
        resumenCobros
      };
    });
  }

  /**
   * Obtiene una ruta completa con todas sus paradas
   */
  async getRutaById(rutaId: string): Promise<DespachoRutaConParadas | null> {
    const { data: rutaData, error: rutaErr } = await supabase
      .from('despachos_rutas')
      .select('*')
      .eq('id', rutaId)
      .is('eliminado_en', null)
      .single();

    if (rutaErr || !rutaData) {
      console.error('Error al buscar ruta:', rutaErr);
      return null;
    }

    const { data: paradasData, error: paradasErr } = await supabase
      .from('despacho_paradas')
      .select('*')
      .eq('ruta_id', rutaId)
      .order('orden', { ascending: true });

    if (paradasErr) {
      console.error('Error al buscar paradas:', paradasErr);
      throw paradasErr;
    }

    const ruta = this.mapRutaDbToDomain(rutaData);
    const paradas = (paradasData || []).map(p => this.mapParadaDbToDomain(p));
    const paradasProblema = paradas.filter(
      p => p.estado === 'NO_ENTREGADO' || p.estado === 'REPROGRAMADO'
    ).length;
    const paradasEnCamino = paradas.filter(p => p.estado === 'EN_CAMINO').length;
    const resumenCobros = calcularResumenCobros(paradas);

    return {
      ...ruta,
      paradasProblema,
      paradasEnCamino,
      resumenCobros,
      paradas
    };
  }

  /**
   * Crea una ruta con todas sus paradas de forma atómica
   */
  async crearRutaConParadas(
    rutaInput: CrearRutaInput,
    paradasInput: CrearParadaInput[]
  ): Promise<DespachoRutaConParadas> {
    const limaDate = getLimaDateString();
    const datePrefix = limaDate.replace(/-/g, '');
    const randomSuffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 6).toUpperCase()
        : Math.random().toString(36).slice(2, 8).toUpperCase();
    const codigoRuta = `RUT-${datePrefix}-${randomSuffix}`;

    const fechaDespacho = rutaInput.fechaDespacho || limaDate;

    const { data: rutaCreada, error: rutaErr } = await supabase
      .from('despachos_rutas')
      .insert({
        codigo_ruta: codigoRuta,
        nombre_ruta: rutaInput.nombreRuta.trim(),
        fecha_despacho: fechaDespacho,
        chofer_nombre: rutaInput.choferNombre.trim(),
        chofer_telefono: rutaInput.choferTelefono ? rutaInput.choferTelefono.trim() : null,
        vehiculo_placa: rutaInput.vehiculoPlaca ? rutaInput.vehiculoPlaca.trim().toUpperCase() : null,
        notas: rutaInput.notas ? rutaInput.notas.trim() : null,
        estado: 'EN_RUTA',
        total_paradas: paradasInput.length,
        paradas_entregadas: 0
      })
      .select()
      .single();

    if (rutaErr || !rutaCreada) {
      console.error('Error creando ruta:', rutaErr);
      throw rutaErr;
    }

    const paradasPayload = paradasInput.map((p, idx) => {
      const phoneNorm = normalizePhoneNumber(p.telefono);
      return {
        ruta_id: rutaCreada.id,
        orden: p.orden ?? idx + 1,
        destinatario: p.destinatario.trim(),
        wr_bultos: p.wrBultos.trim() || '1 CJ',
        direccion: p.direccion.trim(),
        distrito: p.distrito.trim(),
        telefono_raw: p.telefono.trim(),
        telefono_normalizado: phoneNorm.normalized || p.telefono.trim(),
        monto_cobro: Number(p.montoCobro) || 0,
        moneda_cobro: p.monedaCobro || 'PEN',
        estado: 'PENDIENTE'
      };
    });

    const { data: paradasCreadas, error: paradasErr } = await supabase
      .from('despacho_paradas')
      .insert(paradasPayload)
      .select();

    if (paradasErr) {
      console.error('Error insertando paradas:', paradasErr);
      await supabase.from('despachos_rutas').delete().eq('id', rutaCreada.id);
      throw paradasErr;
    }

    const ruta = this.mapRutaDbToDomain(rutaCreada);
    const paradas = (paradasCreadas || []).map(p => this.mapParadaDbToDomain(p));

    return {
      ...ruta,
      paradasProblema: 0,
      paradasEnCamino: 0,
      resumenCobros: calcularResumenCobros(paradas),
      paradas
    };
  }

  /**
   * Edita una ruta publicada y sincroniza sus paradas (actualiza existentes sin perder
   * estado/fotos/cobros, elimina removidas e inserta nuevas).
   */
  async actualizarRutaConParadas(
    rutaId: string,
    rutaInput: ActualizarRutaInput,
    paradasInput: CrearParadaInput[]
  ): Promise<DespachoRutaConParadas> {
    const nombreRutaFinal =
      (rutaInput.nombreRuta || '').trim() ||
      `Ruta ${rutaInput.fechaDespacho} - ${rutaInput.choferNombre.trim()}`;

    const { error: rutaErr } = await supabase
      .from('despachos_rutas')
      .update({
        nombre_ruta: nombreRutaFinal,
        fecha_despacho: rutaInput.fechaDespacho,
        chofer_nombre: rutaInput.choferNombre.trim(),
        chofer_telefono: rutaInput.choferTelefono ? rutaInput.choferTelefono.trim() : null,
        vehiculo_placa: rutaInput.vehiculoPlaca ? rutaInput.vehiculoPlaca.trim().toUpperCase() : null,
        notas: rutaInput.notas ? rutaInput.notas.trim() : null,
        actualizado_en: new Date().toISOString()
      })
      .eq('id', rutaId)
      .is('eliminado_en', null);

    if (rutaErr) {
      console.error('Error actualizando ruta:', rutaErr);
      throw rutaErr;
    }

    const { data: existingRows, error: fetchErr } = await supabase
      .from('despacho_paradas')
      .select('id')
      .eq('ruta_id', rutaId);

    if (fetchErr) {
      console.error('Error listando paradas actuales:', fetchErr);
      throw fetchErr;
    }

    const existingIds = new Set((existingRows || []).map(r => r.id));
    const incomingIds = new Set(
      paradasInput.map(p => p.id).filter((id): id is string => Boolean(id && existingIds.has(id)))
    );

    // 1. Actualizar paradas existentes PRIMERO (evita borrar datos si falla un update o insert)
    const toUpdate = paradasInput
      .map((p, idx) => ({ p, orden: idx + 1 }))
      .filter(item => item.p.id && existingIds.has(item.p.id));

    for (const item of toUpdate) {
      const { p, orden } = item;
      const phoneNorm = normalizePhoneNumber(p.telefono);
      const { error: updErr } = await supabase
        .from('despacho_paradas')
        .update({
          orden,
          destinatario: p.destinatario.trim(),
          wr_bultos: p.wrBultos.trim() || '1 CJ',
          direccion: p.direccion.trim(),
          distrito: p.distrito.trim(),
          telefono_raw: p.telefono.trim(),
          telefono_normalizado: phoneNorm.normalized || p.telefono.trim(),
          monto_cobro: Number(p.montoCobro) || 0,
          moneda_cobro: p.monedaCobro || 'PEN'
        })
        .eq('id', p.id!);

      if (updErr) {
        console.error('Error actualizando parada:', updErr);
        throw updErr;
      }
    }

    // 2. Insertar nuevas paradas
    const toInsert = paradasInput
      .map((p, idx) => ({ p, orden: idx + 1 }))
      .filter(item => !item.p.id || !existingIds.has(item.p.id));

    if (toInsert.length > 0) {
      const insertPayload = toInsert.map(({ p, orden }) => {
        const phoneNorm = normalizePhoneNumber(p.telefono);
        return {
          ruta_id: rutaId,
          orden,
          destinatario: p.destinatario.trim(),
          wr_bultos: p.wrBultos.trim() || '1 CJ',
          direccion: p.direccion.trim(),
          distrito: p.distrito.trim(),
          telefono_raw: p.telefono.trim(),
          telefono_normalizado: phoneNorm.normalized || p.telefono.trim(),
          monto_cobro: Number(p.montoCobro) || 0,
          moneda_cobro: p.monedaCobro || 'PEN',
          estado: 'PENDIENTE'
        };
      });

      const { error: insErr } = await supabase
        .from('despacho_paradas')
        .insert(insertPayload);

      if (insErr) {
        console.error('Error insertando nuevas paradas:', insErr);
        throw insErr;
      }
    }

    // 3. Eliminar paradas removidas AL FINAL, solo cuando updates e inserts ya tuvieron éxito
    const idsToDelete = Array.from(existingIds).filter(id => !incomingIds.has(id));
    if (idsToDelete.length > 0) {
      const { error: delErr } = await supabase
        .from('despacho_paradas')
        .delete()
        .in('id', idsToDelete);
      if (delErr) {
        console.error('Error eliminando paradas removidas:', delErr);
        throw delErr;
      }
    }

    const updated = await this.getRutaById(rutaId);
    if (!updated) {
      throw new Error('No se pudo recargar la ruta actualizada.');
    }
    return updated;
  }

  /**
   * Reordena las paradas de una ruta guardando su secuencia 1..N.
   */
  async reordenarParadas(rutaId: string, orderedParadaIds: string[]): Promise<void> {
    for (let idx = 0; idx < orderedParadaIds.length; idx++) {
      const { error } = await supabase
        .from('despacho_paradas')
        .update({ orden: idx + 1 })
        .eq('id', orderedParadaIds[idx])
        .eq('ruta_id', rutaId);

      if (error) {
        console.error('Error reordenando parada:', error);
        throw error;
      }
    }
  }

  /**
   * Actualiza el estado de una parada individual y opcionalmente registra el método de cobro.
   */
  async actualizarEstadoParada(
    paradaId: string,
    estado: EstadoParada,
    motivoOrOptions?: string | ActualizarEstadoParadaOptions
  ): Promise<void> {
    const opts: ActualizarEstadoParadaOptions =
      typeof motivoOrOptions === 'string'
        ? { motivo: motivoOrOptions }
        : (motivoOrOptions || {});

    const nowIso = new Date().toISOString();
    const updatePayload: {
      estado: EstadoParada;
      motivo_no_entrega: string | null;
      entregado_en: string | null;
      metodo_cobro?: MetodoCobroParada | null;
      cobrado_en?: string | null;
    } = {
      estado,
      motivo_no_entrega:
        estado === 'NO_ENTREGADO' || estado === 'REPROGRAMADO'
          ? (opts.motivo ? opts.motivo.trim() : null)
          : null,
      entregado_en: estado === 'ENTREGADO' ? nowIso : null
    };

    if (estado === 'ENTREGADO' && opts.metodoCobro !== undefined) {
      updatePayload.metodo_cobro = opts.metodoCobro;
      updatePayload.cobrado_en = opts.metodoCobro ? nowIso : null;
    } else if (estado === 'PENDIENTE') {
      updatePayload.metodo_cobro = null;
      updatePayload.cobrado_en = null;
    }

    const { error } = await supabase
      .from('despacho_paradas')
      .update(updatePayload)
      .eq('id', paradaId);

    if (error) {
      console.error('Error actualizando estado de parada:', error);
      throw error;
    }
  }

  /**
   * Registra o corrige el método de cobro de una parada sin alterar su estado de entrega.
   */
  async actualizarMetodoCobroParada(
    paradaId: string,
    metodoCobro: MetodoCobroParada | null
  ): Promise<void> {
    const { error } = await supabase
      .from('despacho_paradas')
      .update({
        metodo_cobro: metodoCobro,
        cobrado_en: metodoCobro ? new Date().toISOString() : null
      })
      .eq('id', paradaId);

    if (error) {
      console.error('Error actualizando método de cobro:', error);
      throw error;
    }
  }

  /**
   * Lista paradas recientes marcadas como NO_ENTREGADO o REPROGRAMADO para jalarlas a una nueva ruta.
   */
  async getParadasReprogramables(limit = 40): Promise<ParadaReprogramableItem[]> {
    const { data, error } = await supabase
      .from('despacho_paradas')
      .select(`
        id,
        ruta_id,
        destinatario,
        wr_bultos,
        direccion,
        distrito,
        telefono_raw,
        monto_cobro,
        moneda_cobro,
        estado,
        motivo_no_entrega,
        despachos_rutas!inner (
          codigo_ruta,
          fecha_despacho,
          eliminado_en
        )
      `)
      .in('estado', ['NO_ENTREGADO', 'REPROGRAMADO'])
      .is('despachos_rutas.eliminado_en', null)
      .order('creado_en', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Error consultando paradas reprogramables:', error);
      throw error;
    }

    return (data || []).map((row: any) => {
      const { wrCodes, bultos } = splitWrBultosSnapshot(row.wr_bultos);
      const rutaRel = Array.isArray(row.despachos_rutas) ? row.despachos_rutas[0] : row.despachos_rutas;
      return {
        id: row.id,
        rutaId: row.ruta_id,
        codigoRuta: rutaRel?.codigo_ruta || '',
        fechaDespacho: rutaRel?.fecha_despacho || '',
        destinatario: row.destinatario,
        wrBultos: row.wr_bultos,
        wrCodes,
        bultos,
        direccion: row.direccion,
        distrito: row.distrito,
        telefono: row.telefono_raw,
        montoCobro: Number(row.monto_cobro) || 0,
        monedaCobro: (row.moneda_cobro === 'USD' ? 'USD' : 'PEN'),
        estado: row.estado,
        motivoNoEntrega: row.motivo_no_entrega
      };
    });
  }

  /**
   * Obtiene historial reciente de paradas para sugerencias de autocompletado en el constructor.
   */
  async getHistorialParadasRecientes(limit = 120): Promise<HistorialParadaMinima[]> {
    const { data, error } = await supabase
      .from('despacho_paradas')
      .select('id, destinatario, direccion, distrito, telefono_raw, wr_bultos')
      .order('creado_en', { ascending: false })
      .limit(limit);

    if (error) {
      console.warn('No se pudo cargar historial de paradas para autocompletado:', error);
      return [];
    }

    return (data || []).map(row => ({
      id: row.id,
      destinatario: row.destinatario,
      direccion: row.direccion,
      distrito: row.distrito,
      telefonoRaw: row.telefono_raw,
      wrBultos: row.wr_bultos
    }));
  }

  /**
   * Mueve una ruta a la papelera (soft delete)
   */
  async eliminarRuta(rutaId: string, operatorName?: string, motivo?: string): Promise<void> {
    let userId: string | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData?.session?.user?.id || null;
    } catch {
      userId = null;
    }
    const { error } = await supabase
      .from('despachos_rutas')
      .update({
        eliminado_en: new Date().toISOString(),
        eliminado_por: userId,
        eliminado_por_nombre: operatorName || 'Operador AMEX',
        motivo_eliminacion: motivo || 'Movido a la papelera desde 16. Rutas & Despacho Chofer'
      })
      .eq('id', rutaId)
      .is('eliminado_en', null);

    if (error) {
      console.error('Error moviendo ruta a la papelera:', error);
      throw error;
    }
  }

  /**
   * Sube una fotografía o comprobante de entrega para una parada
   */
  async subirFotoParada(
    paradaId: string,
    file: File,
    destinatario?: string
  ): Promise<{ url: string; fotos: string[] }> {
    const formData = new FormData();
    formData.append('file', file);
    if (destinatario) {
      formData.append('destinatario', destinatario);
    }

    const res = await fetch(`/api/despacho/paradas/${paradaId}/fotos`, {
      method: 'POST',
      body: formData
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Error al subir la fotografía de la parada.');
    }

    return {
      url: data.url,
      fotos: data.fotos || []
    };
  }

  /**
   * Elimina una foto previamente asociada a una parada
   */
  async eliminarFotoParada(paradaId: string, fotoUrl: string): Promise<string[]> {
    const res = await fetch(`/api/despacho/paradas/${paradaId}/fotos`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fotoUrl })
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Error al eliminar la fotografía de la parada.');
    }

    return data.fotos || [];
  }

  /**
   * Obtiene la lista de usuarios registrados en el sistema para asignación como chofer
   */
  async getUsuariosChoferes(): Promise<{ id: string; nombre_completo: string; email: string; rol_nombre: string }[]> {
    try {
      const res = await fetch('/api/usuarios', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.usuarios) && json.usuarios.length > 0) {
          return json.usuarios;
        }
      }
    } catch (err) {
      console.warn('Error al llamar /api/usuarios:', err);
    }

    try {
      const { data } = await supabase
        .from('perfiles_usuarios')
        .select('id, nombre_completo, email, activo')
        .eq('activo', true)
        .order('nombre_completo');

      if (data && data.length > 0) {
        return data.map(d => ({
          id: d.id,
          nombre_completo: d.nombre_completo || d.email?.split('@')[0] || 'Usuario',
          email: d.email || '',
          rol_nombre: 'Usuario'
        }));
      }
    } catch {
      // Ignorar fallback
    }

    return [];
  }

  /**
   * Sube una fotografía o evidencia general para una ruta completa
   */
  async subirFotoRuta(
    rutaId: string,
    file: File,
    nombreRuta?: string
  ): Promise<{ url: string; fotos: string[] }> {
    const formData = new FormData();
    formData.append('file', file);
    if (nombreRuta) {
      formData.append('nombreRuta', nombreRuta);
    }

    const res = await fetch(`/api/despacho/rutas/${rutaId}/fotos`, {
      method: 'POST',
      body: formData,
      credentials: 'include'
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Error al subir la fotografía de la ruta.');
    }

    return {
      url: data.url,
      fotos: data.fotos || []
    };
  }

  /**
   * Elimina una foto asociada a una ruta
   */
  async eliminarFotoRuta(rutaId: string, fotoUrl: string): Promise<string[]> {
    const res = await fetch(`/api/despacho/rutas/${rutaId}/fotos`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fotoUrl }),
      credentials: 'include'
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Error al eliminar la fotografía de la ruta.');
    }

    return data.fotos || [];
  }

  /**
   * Extrae paradas de entrega usando AMEXito IA desde una o varias imágenes y/o texto.
   */
  async parseRutaWithAi(input: {
    text?: string;
    images?: string[];
  }): Promise<{
    paradas: CrearParadaInput[];
    stats: {
      rawCount: number;
      paradasCount: number;
      mergedCount: number;
      totalWrCount: number;
      imageCount: number;
    };
  }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
    } catch {
      // Continuar usando cookies HttpOnly
    }

    const res = await fetch('/api/ai/parse-ruta', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: input.text?.trim() || undefined,
        images: input.images && input.images.length > 0 ? input.images : undefined,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success || !json?.data) {
      throw new Error(json?.error || 'AMEXito IA no pudo procesar las imágenes o el texto.');
    }

    return json.data;
  }

  private mapRutaDbToDomain(db: any): DespachoRuta {
    return {
      id: db.id,
      codigoRuta: db.codigo_ruta,
      nombreRuta: db.nombre_ruta,
      fechaDespacho: db.fecha_despacho,
      choferNombre: db.chofer_nombre,
      choferTelefono: db.chofer_telefono,
      vehiculoPlaca: db.vehiculo_placa,
      estado: db.estado,
      totalParadas: db.total_paradas ?? 0,
      paradasEntregadas: db.paradas_entregadas ?? 0,
      notas: db.notas,
      fotos: Array.isArray(db.fotos) ? db.fotos : [],
      creadoPor: db.creado_por,
      creadoEn: db.creado_en,
      actualizadoEn: db.actualizado_en
    };
  }

  private mapParadaDbToDomain(db: any): DespachoParada {
    return {
      id: db.id,
      rutaId: db.ruta_id,
      orden: db.orden,
      destinatario: db.destinatario,
      wrBultos: db.wr_bultos,
      direccion: db.direccion,
      distrito: db.distrito,
      telefonoRaw: db.telefono_raw,
      telefonoNormalizado: db.telefono_normalizado,
      montoCobro: Number(db.monto_cobro) || 0,
      monedaCobro: db.moneda_cobro === 'USD' ? 'USD' : 'PEN',
      metodoCobro: (db.metodo_cobro as MetodoCobroParada | null) || null,
      cobradoEn: db.cobrado_en || null,
      estado: db.estado,
      motivoNoEntrega: db.motivo_no_entrega,
      entregadoEn: db.entregado_en,
      fotos: Array.isArray(db.fotos) ? db.fotos : [],
      creadoEn: db.creado_en
    };
  }
}

export const despachoService = new DespachoService();
