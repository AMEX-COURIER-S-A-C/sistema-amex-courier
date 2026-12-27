import { supabase } from '@/lib/supabase/client';
import { ActaEntregaData, ActaHistorialItem } from '../types';
import {
  deserializeHistorialPaquetes,
  getResolvedActaItems,
  sanitizeActaRecibidoDni,
  syncPaquetesDetalle,
} from '../utils/actaPackages';

export const ActaCloudService = {
  /**
   * Carga el borrador activo del usuario desde Supabase
   */
  async loadDraftFromCloud(userEmail?: string): Promise<ActaEntregaData | null> {
    if (!userEmail) return null;
    try {
      const { data, error } = await supabase
        .from('actas_entrega_borradores')
        .select('form_data')
        .eq('usuario_email', userEmail.toLowerCase().trim())
        .maybeSingle();

      if (error || !data || !data.form_data) {
        return null;
      }

      const raw = data.form_data as ActaEntregaData;
      const detalle = syncPaquetesDetalle(raw.paquetes || [], raw.paquetesDetalle);
      return {
        ...raw,
        recibidoPorDni: sanitizeActaRecibidoDni(raw.recibidoPorDni),
        paquetes: detalle.map((d) => d.wr),
        paquetesDetalle: detalle,
      };
    } catch (err) {
      console.warn('[ActaCloudService] Error al cargar borrador de la nube:', err);
      return null;
    }
  },

  /**
   * Guarda o actualiza el borrador del acta de entrega en la nube
   */
  async saveDraftToCloud(params: {
    formData: ActaEntregaData;
    userEmail: string;
    userId?: string;
  }): Promise<boolean> {
    if (!params.userEmail) return false;
    try {
      const { error } = await supabase.from('actas_entrega_borradores').upsert(
        {
          usuario_id: params.userId || null,
          usuario_email: params.userEmail.toLowerCase().trim(),
          form_data: params.formData,
          actualizado_en: new Date().toISOString()
        },
        { onConflict: 'usuario_email' }
      );

      if (error) {
        console.warn('[ActaCloudService] Error guardando borrador en la nube:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[ActaCloudService] Error en saveDraftToCloud:', err);
      return false;
    }
  },

  /**
   * Limpia el borrador del usuario en la nube al restablecer el formulario
   */
  async clearDraftFromCloud(userEmail?: string): Promise<boolean> {
    if (!userEmail) return false;
    try {
      const { error } = await supabase
        .from('actas_entrega_borradores')
        .delete()
        .eq('usuario_email', userEmail.toLowerCase().trim());

      return !error;
    } catch (err) {
      console.warn('[ActaCloudService] Error en clearDraftFromCloud:', err);
      return false;
    }
  },

  /**
   * Obtiene el historial global de actas emitidas desde la nube
   * (compatible con registros legacy string[] y registros detallados ActaPaqueteItem[])
   */
  async fetchHistorialFromCloud(limit: number = 30): Promise<ActaHistorialItem[]> {
    try {
      const { data, error } = await supabase
        .from('actas_entrega_historial')
        .select('*')
        .is('eliminado_en', null)
        .order('creado_en', { ascending: false })
        .limit(limit);

      if (error || !data) {
        return [];
      }

      return data.map((row: any) => {
        const { paquetes, paquetesDetalle } = deserializeHistorialPaquetes(row.paquetes);
        return {
          id: row.id,
          fecha: row.fecha || '',
          remitente: 'AMEX COURRIER',
          destinatario: row.destinatario || '',
          paquetes,
          paquetesDetalle,
          cargoTexto: row.observaciones || '',
          recibidoPorNombre: row.destinatario || '',
          recibidoPorDni: sanitizeActaRecibidoDni(row.destinatario_dni),
          recibidoPorFecha: row.fecha || '',
          recibidoPorHora: '',
          logoStyle: 'clean',
          creadoEn: row.creado_en,
          operadorNombre: row.operador_nombre,
          operadorEmail: row.operador_email
        };
      });
    } catch (err) {
      console.warn('[ActaCloudService] Error al obtener historial:', err);
      return [];
    }
  },

  /**
   * Guarda un acta emitida en el historial permanente de Supabase
   */
  async saveActaToCloud(params: {
    data: ActaEntregaData;
    operadorNombre?: string;
    operadorEmail?: string;
    operadorId?: string;
  }): Promise<string | null> {
    try {
      const codigoActa = `ACT-${Date.now().toString().slice(-6)}`;
      const paquetesDetalle = getResolvedActaItems(params.data);
      const { data, error } = await supabase
        .from('actas_entrega_historial')
        .insert({
          codigo_acta: codigoActa,
          destinatario: params.data.destinatario || 'CLIENTE AMEX',
          destinatario_dni: params.data.recibidoPorDni || null,
          paquetes: paquetesDetalle,
          fecha: params.data.fecha || new Date().toLocaleDateString(),
          observaciones: params.data.cargoTexto || null,
          operador_nombre: params.operadorNombre || 'Operador Logístico',
          operador_email: params.operadorEmail || null,
          operador_id: params.operadorId || null
        })
        .select('id')
        .single();

      if (error) {
        console.warn('[ActaCloudService] Error registrando acta en historial:', error.message);
        return null;
      }

      return data?.id || null;
    } catch (err) {
      console.warn('[ActaCloudService] Error en saveActaToCloud:', err);
      return null;
    }
  },

  /**
   * Mueve un acta del historial a la Papelera (Soft Delete)
   */
  async deleteActaFromCloud(actaId: string, operatorName?: string): Promise<boolean> {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData?.session?.user?.id || null;
      const { error } = await supabase
        .from('actas_entrega_historial')
        .update({
          eliminado_en: new Date().toISOString(),
          eliminado_por: userId,
          eliminado_por_nombre: operatorName || 'Operador AMEX',
          motivo_eliminacion: 'Movido a la papelera desde 10. Formato de Entrega'
        })
        .eq('id', actaId)
        .is('eliminado_en', null);

      return !error;
    } catch (err) {
      console.warn('[ActaCloudService] Error al mover acta a papelera:', err);
      return false;
    }
  }
};
