import { supabase } from '@/lib/supabase/client';
import {
  Paquete,
  TipoUbicacion,
  TipoEstadoTib,
  TipoEstadoEntrega,
  TipoEstadoAmex,
  EstanteriaPosicion,
  MovimientoKardex,
  AlmacenSede
} from '@/types';
import { BatchShelfData, DirectZoneData, SinglePositionData, TransferFormData } from '../types';
import {
  buildWarehouseLocationCatalog,
  isLevelLessPisoValue,
  parseWarehouseLocation,
  resolveLocationWithCatalog,
  sanitizeLocationCode,
} from '@/lib/validations/locations';
import { notifyWarehouseLocationsChanged } from '@/lib/warehouse/useWarehouseLocations';
import { serializeShelfFilter } from '../utils/shelfFilter';
import {
  detectPackageConflict,
  type PackageConflictDetails,
} from '@/lib/inventory/optimisticLock';

export interface BatchStatusChangeResult {
  updatedList: Paquete[];
  skippedList: Paquete[];
}

export const inventoryService = {
  // Sedes
  async getSedes(): Promise<AlmacenSede[]> {
    const { data } = await supabase
      .from('almacenes_sedes')
      .select('*')
      .order('nombre', { ascending: true });

    if (!data) return [];
    return data.map(s => ({
      id: s.id,
      codigo: s.codigo,
      nombre: s.nombre,
      tipo: s.tipo || 'ALMACEN',
      direccion: s.direccion || '',
      ciudad: s.ciudad || '',
      pais: s.pais || '',
      esActivo: s.es_activo ?? true,
      creadoEn: s.creado_en || ''
    }));
  },

  // Posiciones de estantería activas (excluye Papelera)
  async getPosiciones(): Promise<EstanteriaPosicion[]> {
    const { data } = await supabase
      .from('estanterias_posiciones')
      .select('*')
      .is('eliminado_en', null)
      .order('codigo_posicion', { ascending: true });

    if (!data) return [];
    return data.map(p => ({
      id: p.id,
      almacenId: p.almacen_id || '',
      codigoEstante: p.codigo_estante,
      nivelPiso: p.nivel_piso,
      codigoPosicion: p.codigo_posicion,
      zonaTipo: p.zona_tipo || 'ALMACENAJE',
      descripcion: p.descripcion || '',
      creadoEn: p.creado_en || ''
    }));
  },

  // Movimientos Kardex
  async getKardex(limit = 200): Promise<MovimientoKardex[]> {
    const { data } = await supabase
      .from('movimientos_kardex')
      .select('*')
      .order('creado_en', { ascending: false })
      .limit(limit);

    if (!data) return [];
    return data.map(k => ({
      id: k.id,
      paqueteId: k.paquete_id || undefined,
      codigoPaquete: k.codigo_paquete,
      consignatario: k.consignatario || '',
      origenDescripcion: k.origen_descripcion,
      destinoDescripcion: k.destino_descripcion,
      tipoMovimiento: k.tipo_movimiento,
      motivo: k.motivo || '',
      usuarioOperador: k.usuario_operador || 'Operador AMEX',
      creadoEn: k.creado_en || new Date().toISOString()
    }));
  },

  // Traslado / Reubicación de paquetes
  async executeTransfer(
    idsToMove: string[],
    transferData: TransferFormData,
    paquetesList: Paquete[],
    catalogPositions?: EstanteriaPosicion[]
  ): Promise<{ updatedPackages: Paquete[]; kardexWarning?: string }> {
    const uniqueIds = Array.from(new Set(idsToMove.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return { updatedPackages: [] };
    }

    const rawPos =
      transferData.targetPiso && transferData.targetPiso.toUpperCase() !== 'N/A'
        ? `${transferData.targetAnaquel}-${transferData.targetPiso}`
        : transferData.targetAnaquel;

    let posRowsForCatalog: Array<{
      codigo_estante?: string;
      nivel_piso?: string;
      codigo_posicion?: string;
      codigoEstante?: string;
      nivelPiso?: string;
      codigoPosicion?: string;
    }> = catalogPositions && catalogPositions.length > 0 ? catalogPositions : [];

    if (posRowsForCatalog.length === 0) {
      const { data: posRows } = await supabase
        .from('estanterias_posiciones')
        .select('codigo_estante, nivel_piso, codigo_posicion')
        .is('eliminado_en', null);
      posRowsForCatalog = posRows || [];
    }

    const catalog = buildWarehouseLocationCatalog(posRowsForCatalog);
    const parsed = resolveLocationWithCatalog(rawPos, catalog);
    if (catalog.size > 0 && !parsed.isValid) {
      throw new Error(
        `La ubicación "${parsed.posicionEstante}" no está registrada en Configuración de Almacén.`
      );
    }
    const targetAnaquel = parsed.anaquel;
    const targetPiso = parsed.piso;
    const targetPos = parsed.posicionEstante;

    const nowTransfer = new Date().toISOString();
    const isDeliveryTarget = transferData.targetUbicacion === 'Entregado';
    const updatePayload: Record<string, unknown> = {
      ubicacion_actual: transferData.targetUbicacion,
      anaquel: targetAnaquel,
      piso: targetPiso,
      posicion_estante: targetPos,
      actualizado_en: nowTransfer
    };
    if (isDeliveryTarget) {
      updatePayload.estado_amex = 'entregado';
    }

    for (let i = 0; i < uniqueIds.length; i += 150) {
      const chunk = uniqueIds.slice(i, i + 150);
      const { error: moveErr } = await supabase
        .from('paquetes')
        .update(updatePayload)
        .in('id', chunk);
      if (moveErr) throw new Error(moveErr.message || 'No se pudo actualizar la ubicación en base de datos.');
    }

    const pkgById = new Map<string, Paquete>();
    for (const p of paquetesList) {
      pkgById.set(p.id, p);
    }

    const kardexInserts = [];
    const updatedPackages: Paquete[] = [];

    for (const id of uniqueIds) {
      const pkg = pkgById.get(id);
      if (pkg) {
        const origenStr = `${pkg.ubicacionActual} (${pkg.posicionEstante || 'OFI'})`;
        const destinoStr = `${transferData.targetUbicacion} (${targetPos})`;

        kardexInserts.push({
          paquete_id: pkg.id,
          codigo_paquete: pkg.numeroReciboBodega,
          consignatario: pkg.nombreConsignatario || 'Cliente AMEX',
          origen_descripcion: origenStr,
          destino_descripcion: destinoStr,
          tipo_movimiento: 'REUBICACION',
          motivo: transferData.motivo,
          usuario_operador: transferData.operador
        });

        updatedPackages.push({
          ...pkg,
          ubicacionActual: transferData.targetUbicacion,
          estadoAmex: isDeliveryTarget ? 'entregado' : pkg.estadoAmex,
          anaquel: targetAnaquel,
          piso: targetPiso || undefined,
          posicionEstante: targetPos,
          actualizadoEn: nowTransfer
        });
      }
    }

    // Registrar historial en Kardex en chunks de 150 sin revertir ni reportar falso error si los paquetes YA se movieron
    let kardexWarning: string | undefined;
    if (kardexInserts.length > 0) {
      try {
        for (let i = 0; i < kardexInserts.length; i += 150) {
          const chunk = kardexInserts.slice(i, i + 150);
          const { error: kardexErr } = await supabase.from('movimientos_kardex').insert(chunk);
          if (kardexErr) {
            throw kardexErr;
          }
        }
      } catch (kErr) {
        console.warn('[executeTransfer] Paquetes trasladados pero falló registro en Kardex:', kErr);
        kardexWarning = 'Los paquetes sí se trasladaron, pero hubo un problema al guardar el registro en Kardex.';
      }
    }

    return { updatedPackages, kardexWarning };
  },

  // Guardar edición de paquete
  async updatePackage(updated: Paquete): Promise<void> {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('paquetes')
      .update({
        numero_recibo_bodega: updated.numeroReciboBodega,
        tracking: updated.tracking || '',
        tipo_empaque: updated.tipoEmpaque,
        nombre_consignatario: updated.nombreConsignatario,
        descripcion: updated.descripcion,
        peso_kg: updated.pesoKg,
        ubicacion_actual: updated.ubicacionActual,
        anaquel: updated.anaquel,
        piso: updated.piso,
        posicion_estante: updated.posicionEstante,
        estado_tib: updated.estadoTib || updated.estadoEntrega || 'EnAlmacen',
        estado_amex:
          updated.estadoAmex === 'recibido' || updated.estadoAmex === 'listo_recojo'
            ? 'en_almacen'
            : (updated.estadoAmex || 'en_almacen'),
        tipo_entrega:
          updated.tipoEntrega === 'Motorizado'
            ? 'Motorizado o Carro'
            : (updated.tipoEntrega || null),
        detalle_entrega: updated.detalleEntrega || null,
        actualizado_en: nowIso
      })
      .eq('id', updated.id);
    if (error) throw error;
  },

  // Eliminar paquete individual con Soft Delete y Auditoría
  async deletePackage(id: string, motivo: string = 'Eliminación manual desde Almacén Lince'): Promise<void> {
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id || null;
    const now = new Date().toISOString();

    const { error: delErr } = await supabase
      .from('paquetes')
      .update({
        eliminado_en: now,
        eliminado_por: userId,
        motivo_eliminacion: motivo
      })
      .eq('id', id);
    if (delErr) throw delErr;

    const { error: audErr } = await supabase.from('auditoria_sistema').insert({
      usuario_id: userId,
      usuario_nombre: authData?.user?.user_metadata?.nombre_completo || 'Operador Logístico AMEX',
      usuario_email: authData?.user?.email || 'sistemaamexcourier@gmail.com',
      modulo: 'INVENTARIO',
      accion: 'ELIMINAR_SOFT',
      registro_id: id,
      detalles: `Eliminación lógica de paquete individual. Motivo: ${motivo}`,
      valores_anteriores: { id, eliminado: false },
      valores_nuevos: { id, eliminado_en: now, motivo_eliminacion: motivo }
    });
    if (audErr) {
      console.warn('Error registrando auditoría de deletePackage:', audErr);
    }
  },

  // Cambio rápido de estado individual TIB
  async quickStatusChange(pkg: Paquete, newStatus: TipoEstadoEntrega): Promise<void> {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('paquetes')
      .update({ estado_tib: newStatus, actualizado_en: nowIso })
      .eq('id', pkg.id);
    if (error) throw error;

    const { error: kardexErr } = await supabase.from('movimientos_kardex').insert({
      paquete_id: pkg.id,
      codigo_paquete: pkg.numeroReciboBodega,
      consignatario: pkg.nombreConsignatario || 'Cliente AMEX',
      origen_descripcion: `AmexLince (${pkg.posicionEstante || 'REC'})`,
      destino_descripcion: `Estado TIB actualizado a: ${newStatus}`,
      tipo_movimiento: newStatus === 'Entregado' ? 'ENTREGA' : 'ESTADO_CAMBIO',
      motivo: 'Ajuste operativo desde Almacén Central Lince',
      usuario_operador: 'Operador Logístico AMEX'
    });
    if (kardexErr) {
      console.warn('Error registrando Kardex en quickStatusChange:', kardexErr);
    }
  },

  // Cambio rápido de estado operativo individual AMEX
  async quickStatusAmexChange(pkg: Paquete, newStatusAmex: TipoEstadoAmex): Promise<void> {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('paquetes')
      .update({ estado_amex: newStatusAmex, actualizado_en: nowIso })
      .eq('id', pkg.id);
    if (error) throw error;

    const { error: kardexErr } = await supabase.from('movimientos_kardex').insert({
      paquete_id: pkg.id,
      codigo_paquete: pkg.numeroReciboBodega,
      consignatario: pkg.nombreConsignatario || 'Cliente AMEX',
      origen_descripcion: `AmexLince (${pkg.posicionEstante || 'REC'})`,
      destino_descripcion: `Estado AMEX actualizado a: ${newStatusAmex}`,
      tipo_movimiento: newStatusAmex === 'entregado' ? 'ENTREGA' : 'ESTADO_CAMBIO',
      motivo: 'Ajuste de ciclo interno AMEX desde Almacén Central Lince',
      usuario_operador: 'Operador Logístico AMEX'
    });
    if (kardexErr) {
      console.warn('Error registrando Kardex en quickStatusAmexChange:', kardexErr);
    }
  },

  // Entrega con modalidad obligatoria (Presencial, Agencia, Domicilio, Motorizado)
  async quickDeliver(
    pkg: Paquete,
    tipoEntrega: string,
    detalleEntrega?: string,
    usuarioOperador?: string
  ): Promise<Paquete> {
    if (!tipoEntrega) {
      throw new Error('Debes seleccionar una modalidad de entrega.');
    }
    if (tipoEntrega === 'Agencia' && !detalleEntrega?.trim()) {
      throw new Error('Debes seleccionar o indicar la agencia de transporte.');
    }

    const nowIso = new Date().toISOString();
    const normalizedTipoEntrega =
      tipoEntrega === 'Motorizado' ? 'Motorizado o Carro' : tipoEntrega;
    const cleanDetalle = detalleEntrega?.trim() || undefined;
    
    let detalleKardex = normalizedTipoEntrega;
    if (normalizedTipoEntrega === 'Agencia') {
      detalleKardex = `Agencia ${cleanDetalle}`;
    } else if (normalizedTipoEntrega === 'Motorizado o Carro') {
      detalleKardex = `Motorizado o Carro Cliente ${cleanDetalle ? `(${cleanDetalle})` : ''}`.trim();
    } else if (normalizedTipoEntrega === 'Domicilio') {
      detalleKardex = 'A Domicilio (Carro AMEX)';
    } else if (normalizedTipoEntrega === 'Presencial') {
      detalleKardex = 'Presencial (Mostrador Lince)';
    }

    const { error: deliverErr } = await supabase
      .from('paquetes')
      .update({
        estado_amex: 'entregado',
        estado_tib: 'Entregado',
        ubicacion_actual: 'Entregado',
        tipo_entrega: normalizedTipoEntrega,
        detalle_entrega: cleanDetalle || null,
        actualizado_en: nowIso
      })
      .eq('id', pkg.id);
    if (deliverErr) throw deliverErr;

    const { error: kardexDeliverErr } = await supabase.from('movimientos_kardex').insert({
      paquete_id: pkg.id,
      codigo_paquete: pkg.numeroReciboBodega,
      consignatario: pkg.nombreConsignatario || 'Cliente AMEX',
      origen_descripcion: `AmexLince (${pkg.posicionEstante || 'REC'})`,
      destino_descripcion: `Entregado al Cliente - Modalidad: ${detalleKardex}`,
      tipo_movimiento: 'ENTREGA',
      motivo: `Entrega completada [${detalleKardex}]`,
      usuario_operador: usuarioOperador || 'Operador Logístico AMEX'
    });
    if (kardexDeliverErr) {
      console.warn('Error registrando Kardex en quickDeliver:', kardexDeliverErr);
    }

    return {
      ...pkg,
      estadoAmex: 'entregado',
      estadoTib: 'Entregado',
      estadoEntrega: 'Entregado',
      ubicacionActual: 'Entregado',
      tipoEntrega: normalizedTipoEntrega as any,
      detalleEntrega: cleanDetalle,
      actualizadoEn: nowIso
    };
  },

  // Pre-asignar o actualizar modalidad de entrega
  async updateDeliveryMethod(
    pkgId: string,
    tipoEntrega: string,
    detalleEntrega?: string
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const normalizedTipoEntrega =
      tipoEntrega === 'Motorizado' ? 'Motorizado o Carro' : tipoEntrega;
    const { error } = await supabase
      .from('paquetes')
      .update({
        tipo_entrega: normalizedTipoEntrega,
        detalle_entrega: detalleEntrega || null,
        actualizado_en: nowIso
      })
      .eq('id', pkgId);
    if (error) throw error;
  },

  // Bloqueo optimista fail-closed: si no se puede verificar frescura contra BD, se aborta la mutación
  async verifyPackagesFreshness(expectedPackages: Paquete[]): Promise<{
    ok: boolean;
    conflicts: PackageConflictDetails[];
  }> {
    const validTargets = expectedPackages.filter((p) => Boolean(p?.id));
    if (validTargets.length === 0) {
      return { ok: true, conflicts: [] };
    }

    const ids = validTargets.map((p) => p.id);
    const { data, error } = await supabase
      .from('paquetes')
      .select('*')
      .in('id', ids);

    if (error || !data) {
      throw new Error(
        'No se pudo verificar el estado actual de los paquetes en el servidor. Reintenta en unos segundos.'
      );
    }

    const byId = new Map<string, Record<string, unknown>>();
    for (const row of data as Record<string, unknown>[]) {
      byId.set(String(row.id), row);
    }

    const conflicts: PackageConflictDetails[] = [];
    for (const expected of validTargets) {
      const freshRow = byId.get(expected.id) ?? null;
      const conflict = detectPackageConflict(expected, freshRow, mapPaqueteDbRow);
      if (conflict) {
        conflicts.push(conflict);
      }
    }

    return { ok: conflicts.length === 0, conflicts };
  },

  // Verificación fresca fail-closed contra BD para detectar paquetes ya entregados
  async checkDeliveredConflict(ids: string[]): Promise<{
    deliveredIds: string[];
    deliveredPackages: { id: string; numeroReciboBodega: string; nombreConsignatario: string; actualizadoEn?: string }[];
  }> {
    if (!ids || ids.length === 0) {
      return { deliveredIds: [], deliveredPackages: [] };
    }

    const deliveredRows: Array<{
      id: string;
      numero_recibo_bodega?: string;
      nombre_consignatario?: string;
      actualizado_en?: string;
    }> = [];
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const { data, error } = await supabase
        .from('paquetes')
        .select('id, numero_recibo_bodega, nombre_consignatario, estado_amex, actualizado_en')
        .in('id', chunk)
        .eq('estado_amex', 'entregado');

      if (error || !data) {
        throw new Error(
          'No se pudo confirmar si hay paquetes ya entregados en el servidor. Intenta nuevamente.'
        );
      }
      deliveredRows.push(...data);
    }

    const deliveredPackages = deliveredRows.map((d) => ({
      id: d.id,
      numeroReciboBodega: d.numero_recibo_bodega || '',
      nombreConsignatario: d.nombre_consignatario || '',
      actualizadoEn: d.actualizado_en || undefined
    }));

    return {
      deliveredIds: deliveredPackages.map(d => d.id),
      deliveredPackages
    };
  },

  // Cambio de estado masivo en lote con protección anti-chancado de entregados
  async batchStatusChange(
    selectedIds: string[],
    arg2: Paquete[] | TipoEstadoEntrega,
    arg3: TipoEstadoAmex | Paquete[],
    arg4?: TipoEstadoAmex | TipoEstadoEntrega,
    skipDelivered: boolean = true,
    tipoEntrega?: string,
    detalleEntrega?: string
  ): Promise<BatchStatusChangeResult> {
    let paquetesList: Paquete[] = [];
    let targetStatusAmex: TipoEstadoAmex = 'en_almacen';
    let targetStatusTib: TipoEstadoEntrega | undefined = undefined;

    if (Array.isArray(arg2)) {
      // Firma: batchStatusChange(selectedIds, paquetesList, targetStatusAmex, targetStatusTib?, skipDelivered?)
      paquetesList = arg2;
      const rawAmex = (arg3 as TipoEstadoAmex) || 'en_almacen';
      targetStatusAmex = rawAmex === 'recibido' ? 'en_almacen' : rawAmex;
      targetStatusTib = arg4 as TipoEstadoEntrega | undefined;
    } else {
      // Firma previa: batchStatusChange(selectedIds, targetStatusTib, paquetesList, targetStatusAmex?, skipDelivered?)
      targetStatusTib = arg2 as TipoEstadoEntrega | undefined;
      paquetesList = (arg3 as Paquete[]) || [];
      const rawAmex = (arg4 as TipoEstadoAmex) || 'en_almacen';
      targetStatusAmex = rawAmex === 'recibido' ? 'en_almacen' : rawAmex;
    }

    // Si el estado destino NO es 'entregado' y se solicitó proteger entregados:
    let idsToUpdate = [...selectedIds];
    const skippedList: Paquete[] = [];

    if (targetStatusAmex !== 'entregado' && skipDelivered) {
      // 1. Filtrar los que en memoria ya son 'entregado'
      const memoryDeliveredIds = new Set(
        paquetesList.filter(p => p.estadoAmex === 'entregado').map(p => p.id)
      );

      // 2. Consultar en BD fresca si algún paquete fue marcado como entregado concurrentemente
      const conflictCheck = await this.checkDeliveredConflict(selectedIds);
      const dbDeliveredIds = new Set(conflictCheck.deliveredIds);

      const allDeliveredIds = new Set([...memoryDeliveredIds, ...dbDeliveredIds]);

      idsToUpdate = selectedIds.filter(id => !allDeliveredIds.has(id));

      for (const id of allDeliveredIds) {
        if (selectedIds.includes(id)) {
          const pkg = paquetesList.find(p => p.id === id) || {
            id,
            numeroReciboBodega: conflictCheck.deliveredPackages.find(d => d.id === id)?.numeroReciboBodega || '',
            nombreConsignatario: conflictCheck.deliveredPackages.find(d => d.id === id)?.nombreConsignatario || '',
            estadoAmex: 'entregado'
          } as Paquete;
          skippedList.push(pkg);
        }
      }

      // 🛡️ Alerta de Seguridad: Escudo Anti-Chancado
      if (skippedList.length > 0 && typeof window !== 'undefined') {
        try {
          fetch('/api/admin/alertas-seguridad', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'anti_chancado_entregado',
              detalles: {
                totalPaquetes: skippedList.length,
                accion: `Intento de cambio masivo a estado '${targetStatusAmex}' bloqueado por escudo anti-chancado`,
                paquetes: skippedList.map(p => ({
                  wr: p.numeroReciboBodega,
                  consignatario: p.nombreConsignatario,
                  estadoPrevio: 'ENTREGADO',
                  estadoIntentado: targetStatusAmex.toUpperCase(),
                })),
              },
            }),
          }).catch(() => {});
        } catch {}
      }
    }

    if (idsToUpdate.length === 0) {
      return { updatedList: [], skippedList };
    }

    // 🌙 Alerta de Seguridad: Movimiento Masivo Fuera del Horario Laboral (antes de 7am o después de 9pm)
    if (typeof window !== 'undefined' && idsToUpdate.length >= 5) {
      try {
        const currentHourLima = parseInt(
          new Intl.DateTimeFormat('es-PE', {
            timeZone: 'America/Lima',
            hour: 'numeric',
            hour12: false,
          }).format(new Date()),
          10
        );
        const isOffHours = currentHourLima < 7 || currentHourLima >= 21;
        if (isOffHours) {
          fetch('/api/admin/alertas-seguridad', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'movimiento_fuera_horario',
              detalles: {
                totalPaquetes: idsToUpdate.length,
                accion: `Movimiento masivo de ${idsToUpdate.length} paquetes a estado '${targetStatusAmex}' ejecutado en horario nocturno (${currentHourLima}:00 hrs Lima)`,
              },
            }),
          }).catch(() => {});
        }
      } catch {}
    }

    const nowIso = new Date().toISOString();
    const normalizedTipoEntrega =
      tipoEntrega === 'Motorizado' ? 'Motorizado o Carro' : tipoEntrega;
    const cleanDetalle = detalleEntrega?.trim() || undefined;
    // Por requerimiento: el cambio masivo actualiza estado_amex y datos de entrega si aplica
    const updatePayload: Record<string, any> = {
      estado_amex: targetStatusAmex,
      actualizado_en: nowIso
    };
    if (targetStatusAmex === 'entregado') {
      if (!normalizedTipoEntrega) {
        throw new Error('Debes seleccionar una modalidad de entrega.');
      }
      if (normalizedTipoEntrega === 'Agencia' && !cleanDetalle) {
        throw new Error('Debes seleccionar o indicar la agencia de transporte.');
      }
      updatePayload.tipo_entrega = normalizedTipoEntrega;
      updatePayload.detalle_entrega = cleanDetalle || null;
      updatePayload.ubicacion_actual = 'Entregado';
      updatePayload.estado_tib = 'Entregado';
    }
    if (targetStatusTib) {
      updatePayload.estado_tib = targetStatusTib;
    }

    for (let i = 0; i < idsToUpdate.length; i += 150) {
      const chunk = idsToUpdate.slice(i, i + 150);
      const { error: batchErr } = await supabase.from('paquetes').update(updatePayload).in('id', chunk);
      if (batchErr) throw batchErr;
    }

    const updatedList: Paquete[] = [];
    const kardexInserts = [];

    for (const id of idsToUpdate) {
      const pkg = paquetesList.find(p => p.id === id);
      if (pkg) {
        const updated: Paquete = {
          ...pkg,
          estadoAmex: targetStatusAmex,
          actualizadoEn: nowIso,
          ...(targetStatusAmex === 'entregado'
            ? {
                tipoEntrega: normalizedTipoEntrega as any,
                detalleEntrega: cleanDetalle,
                ubicacionActual: 'Entregado',
                estadoTib: 'Entregado',
                estadoEntrega: 'Entregado'
              }
            : {}),
          ...(targetStatusTib ? { estadoTib: targetStatusTib, estadoEntrega: targetStatusTib } : {})
        };
        updatedList.push(updated);

        let detalleKardex = normalizedTipoEntrega || '';
        if (normalizedTipoEntrega === 'Agencia') {
          detalleKardex = `Agencia ${cleanDetalle}`;
        } else if (normalizedTipoEntrega === 'Motorizado o Carro') {
          detalleKardex = `Motorizado o Carro Cliente ${cleanDetalle ? `(${cleanDetalle})` : ''}`.trim();
        } else if (normalizedTipoEntrega === 'Domicilio') {
          detalleKardex = 'A Domicilio (Carro AMEX)';
        } else if (normalizedTipoEntrega === 'Presencial') {
          detalleKardex = 'Presencial (Mostrador Lince)';
        }

        kardexInserts.push({
          paquete_id: pkg.id,
          codigo_paquete: pkg.numeroReciboBodega,
          consignatario: pkg.nombreConsignatario || 'Cliente AMEX',
          origen_descripcion: `AmexLince (${pkg.posicionEstante || 'REC'})`,
          destino_descripcion: targetStatusAmex === 'entregado'
            ? `Entregado al Cliente - Modalidad: ${detalleKardex}`
            : `Estado AMEX masivo: ${targetStatusAmex}`,
          tipo_movimiento: targetStatusAmex === 'entregado' ? 'ENTREGA' : 'ESTADO_CAMBIO',
          motivo: targetStatusAmex === 'entregado'
            ? `Entrega masiva [${detalleKardex}]`
            : 'Cambio masivo de estado AMEX desde Almacén Lince',
          usuario_operador: 'Operador Logístico AMEX'
        });
      }
    }

    if (kardexInserts.length > 0) {
      const { error: kardexBatchErr } = await supabase.from('movimientos_kardex').insert(kardexInserts);
      if (kardexBatchErr) {
        console.warn('Error registrando Kardex en batchStatusChange:', kardexBatchErr);
      }
    }

    return { updatedList, skippedList };
  },

  // Eliminación masiva en lote con Soft Delete y Auditoría (en chunks + insert único)
  async batchDelete(selectedIds: string[], motivo: string = 'Eliminado desde vista Inventario'): Promise<void> {
    if (!selectedIds.length) return;
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id || null;
    const userName = authData?.user?.user_metadata?.nombre_completo || 'Operador Logístico AMEX';
    const userEmail = authData?.user?.email || 'sistemaamexcourier@gmail.com';
    const now = new Date().toISOString();

    for (let i = 0; i < selectedIds.length; i += 150) {
      const chunk = selectedIds.slice(i, i + 150);
      const { error: delBatchErr } = await supabase
        .from('paquetes')
        .update({
          eliminado_en: now,
          eliminado_por: userId,
          motivo_eliminacion: motivo
        })
        .in('id', chunk);
      if (delBatchErr) throw delBatchErr;
    }

    // Registro inmutable de auditoría en lote (O(1) HTTP en lugar de N+1)
    const auditRows = selectedIds.map((id) => ({
      usuario_id: userId,
      usuario_nombre: userName,
      usuario_email: userEmail,
      modulo: 'INVENTARIO',
      accion: 'ELIMINAR_SOFT',
      registro_id: id,
      detalles: `Eliminación lógica de paquete. Motivo: ${motivo}`,
      valores_anteriores: { id, eliminado: false },
      valores_nuevos: { id, eliminado_en: now, motivo_eliminacion: motivo }
    }));
    for (let i = 0; i < auditRows.length; i += 200) {
      const { error: audErr } = await supabase.from('auditoria_sistema').insert(auditRows.slice(i, i + 200));
      if (audErr) {
        console.warn('Error registrando auditoría en batchDelete:', audErr);
      }
    }
  },

  // Crear Zona Directa sin pisos (nivel_piso = 'N/A')
  async createDirectZone(
    zoneData: DirectZoneData,
    sedesList: AlmacenSede[]
  ): Promise<EstanteriaPosicion> {
    const code = sanitizeLocationCode(zoneData.codigoZona);
    if (!code) {
      throw new Error('Debes ingresar un código válido para la zona.');
    }

    const { data: existing } = await supabase
      .from('estanterias_posiciones')
      .select('id, codigo_posicion')
      .is('eliminado_en', null)
      .ilike('codigo_posicion', code)
      .limit(1);

    if (existing && existing.length > 0) {
      throw new Error(`Ya existe una ubicación activa con el código "${code}".`);
    }

    const sede = sedesList.find(s => s.codigo === zoneData.almacenCodigo);
    const almacenId = sede ? sede.id : null;

    const { data, error } = await supabase
      .from('estanterias_posiciones')
      .insert({
        almacen_id: almacenId,
        codigo_estante: code,
        nivel_piso: 'N/A',
        codigo_posicion: code,
        zona_tipo: (zoneData.zonaTipo || 'PASADIZO').toUpperCase(),
        descripcion: zoneData.descripcion?.trim() || code
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'No se pudo crear la zona directa.');
    }

    notifyWarehouseLocationsChanged();
    return {
      id: data.id,
      almacenId: data.almacen_id || '',
      codigoEstante: data.codigo_estante,
      nivelPiso: data.nivel_piso,
      codigoPosicion: data.codigo_posicion,
      zonaTipo: data.zona_tipo || 'PASADIZO',
      descripcion: data.descripcion || '',
      creadoEn: data.creado_en || ''
    };
  },

  // Crear posición individual
  async createPosition(
    positionData: SinglePositionData,
    sedesList: AlmacenSede[]
  ): Promise<EstanteriaPosicion | null> {
    const sede = sedesList.find(s => s.codigo === positionData.almacenCodigo);
    const almacenId = sede ? sede.id : null;
    const estanteClean = sanitizeLocationCode(positionData.codigoEstante);
    const pisoClean = sanitizeLocationCode(positionData.nivelPiso) || 'P1';
    const isFlat = isLevelLessPisoValue(pisoClean);
    const codigoPos = isFlat ? estanteClean : `${estanteClean}-${pisoClean}`;

    const { data: existing } = await supabase
      .from('estanterias_posiciones')
      .select('id')
      .is('eliminado_en', null)
      .ilike('codigo_posicion', codigoPos)
      .limit(1);

    if (existing && existing.length > 0) {
      throw new Error(`Ya existe una ubicación activa con el código "${codigoPos}".`);
    }

    const { data, error } = await supabase
      .from('estanterias_posiciones')
      .insert({
        almacen_id: almacenId,
        codigo_estante: estanteClean,
        nivel_piso: isFlat ? 'N/A' : pisoClean,
        codigo_posicion: codigoPos,
        zona_tipo: positionData.zonaTipo,
        descripcion: positionData.descripcion
      })
      .select()
      .single();

    if (error || !data) {
      if (error) throw new Error(error.message);
      return null;
    }
    notifyWarehouseLocationsChanged();
    return {
      id: data.id,
      almacenId: data.almacen_id || '',
      codigoEstante: data.codigo_estante,
      nivelPiso: data.nivel_piso,
      codigoPosicion: data.codigo_posicion,
      zonaTipo: data.zona_tipo || 'ALMACENAJE',
      descripcion: data.descripcion || '',
      creadoEn: data.creado_en || ''
    };
  },

  // Crear anaquel completo en lote (N pisos)
  async createBatchShelf(
    batchData: BatchShelfData,
    sedesList: AlmacenSede[]
  ): Promise<EstanteriaPosicion[]> {
    const codigoEstanteClean = sanitizeLocationCode(batchData.codigoEstante);
    const sede = sedesList.find(s => s.codigo === batchData.almacenCodigo);
    const almacenId = sede ? sede.id : null;

    const newPositionsToInsert = [];
    for (let i = 1; i <= batchData.cantidadPisos; i++) {
      const nivelPiso = `P${i}`;
      const codigoPosicion = `${codigoEstanteClean}-${nivelPiso}`;
      newPositionsToInsert.push({
        almacen_id: almacenId,
        codigo_estante: codigoEstanteClean,
        nivel_piso: nivelPiso,
        codigo_posicion: codigoPosicion,
        zona_tipo: batchData.zonaTipo,
        descripcion: batchData.descripcion || `Anaquel ${codigoEstanteClean} - Piso ${i}`
      });
    }

    const candidateCodes = newPositionsToInsert.map(p => p.codigo_posicion);
    const { data: existing } = await supabase
      .from('estanterias_posiciones')
      .select('codigo_posicion')
      .is('eliminado_en', null)
      .in('codigo_posicion', candidateCodes);

    if (existing && existing.length > 0) {
      throw new Error(
        `Ya existen posiciones activas para: ${existing.map(e => e.codigo_posicion).join(', ')}.`
      );
    }

    const { data, error } = await supabase
      .from('estanterias_posiciones')
      .insert(newPositionsToInsert)
      .select();

    if (error || !data) {
      if (error) throw new Error(error.message);
      return [];
    }
    notifyWarehouseLocationsChanged();
    return data.map(p => ({
      id: p.id,
      almacenId: p.almacen_id || '',
      codigoEstante: p.codigo_estante,
      nivelPiso: p.nivel_piso,
      codigoPosicion: p.codigo_posicion,
      zonaTipo: p.zona_tipo || 'ALMACENAJE',
      descripcion: p.descripcion || '',
      creadoEn: p.creado_en || ''
    }));
  },

  // Actualizar posición (y renombrar en cascada los paquetes activos si cambia el código)
  async updatePosition(
    id: string,
    updatedData: {
      codigoEstante?: string;
      nivelPiso?: string;
      zonaTipo: string;
      descripcion?: string;
      operador?: string;
    }
  ): Promise<{ paquetesActualizados: number; codigoNuevo: string }> {
    const { data: currentPos } = await supabase
      .from('estanterias_posiciones')
      .select('codigo_estante, nivel_piso')
      .eq('id', id)
      .single();

    const estante = sanitizeLocationCode(updatedData.codigoEstante ?? currentPos?.codigo_estante);
    const pisoRaw = String(updatedData.nivelPiso ?? currentPos?.nivel_piso ?? 'N/A').trim().toUpperCase();
    const piso = isLevelLessPisoValue(pisoRaw) ? 'N/A' : sanitizeLocationCode(pisoRaw);

    const { data, error } = await supabase.rpc('renombrar_ubicacion_wms', {
      p_posicion_id: id,
      p_nuevo_codigo_estante: estante,
      p_nuevo_nivel_piso: piso,
      p_nueva_zona_tipo: updatedData.zonaTipo,
      p_descripcion: updatedData.descripcion || '',
      p_operador: updatedData.operador || 'Administrador WMS'
    });

    if (error) throw error;
    const result = (data || {}) as {
      success?: boolean;
      error?: string;
      paquetes_actualizados?: number;
      codigo_nuevo?: string;
    };
    if (!result.success) {
      throw new Error(result.error || 'No se pudo actualizar la posición.');
    }

    notifyWarehouseLocationsChanged();
    return {
      paquetesActualizados: Number(result.paquetes_actualizados || 0),
      codigoNuevo: String(result.codigo_nuevo || estante)
    };
  },

  // Cuenta paquetes activos vinculados a una posición antes de permitir eliminarla
  async countActivePackagesInPosition(pos: EstanteriaPosicion): Promise<number> {
    const targetCode = sanitizeLocationCode(pos.codigoPosicion);
    const targetEstante = sanitizeLocationCode(pos.codigoEstante);
    const isFlat = isLevelLessPisoValue(pos.nivelPiso);

    let query = supabase
      .from('paquetes')
      .select('id', { count: 'exact', head: true })
      .is('eliminado_en', null)
      .neq('estado_amex', 'entregado')
      .neq('ubicacion_actual', 'Entregado');

    if (isFlat) {
      query = query.or(`posicion_estante.ilike.${targetCode},anaquel.ilike.${targetCode}`);
    } else {
      query = query.or(
        `posicion_estante.ilike.${targetCode},and(anaquel.ilike.${targetEstante},piso.ilike.${pos.nivelPiso})`
      );
    }

    const { count, error } = await query;
    if (error) {
      throw new Error(`No se pudo verificar ocupación de ${targetCode}: ${error.message}`);
    }
    return count || 0;
  },

  // Mover posición de estantería a la Papelera (bloqueado si tiene paquetes activos)
  async deletePosition(id: string, operatorName?: string): Promise<void> {
    const { data: posRow, error: fetchErr } = await supabase
      .from('estanterias_posiciones')
      .select('*')
      .eq('id', id)
      .is('eliminado_en', null)
      .single();

    if (fetchErr || !posRow) {
      throw new Error('No se encontró la ubicación a eliminar.');
    }

    const activeCount = await this.countActivePackagesInPosition({
      id: posRow.id,
      almacenId: posRow.almacen_id || '',
      codigoEstante: posRow.codigo_estante,
      nivelPiso: posRow.nivel_piso,
      codigoPosicion: posRow.codigo_posicion,
      zonaTipo: posRow.zona_tipo || 'ALMACENAJE',
      descripcion: posRow.descripcion || '',
      creadoEn: posRow.creado_en || '',
    });

    if (activeCount > 0) {
      throw new Error(
        `No puedes eliminar "${posRow.codigo_posicion}" porque tiene ${activeCount} paquete(s) activos en almacén. Reubícalos primero a otra zona o anaquel.`
      );
    }

    let userId: string | null = null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData?.session?.user?.id || null;
    } catch {
      userId = null;
    }
    const { error } = await supabase
      .from('estanterias_posiciones')
      .update({
        eliminado_en: new Date().toISOString(),
        eliminado_por: userId,
        eliminado_por_nombre: operatorName || 'Operador AMEX',
        motivo_eliminacion: 'Movido a la papelera desde Configuración de Estanterías'
      })
      .eq('id', id)
      .is('eliminado_en', null);
    if (error) throw error;
    notifyWarehouseLocationsChanged();
  },

  // Consulta Server-Side de Paquetes en Almacén bajo demanda (sin límites de 1,000)
  async getPaquetesEnAlmacen(): Promise<Paquete[]> {
    const CHUNK_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('paquetes')
        .select('*')
        .is('eliminado_en', null)
        .or('estado_amex.eq.en_almacen,estado_amex.eq.recibido,estado_amex.eq.listo_recojo')
        .order('creado_en', { ascending: false })
        .range(offset, offset + CHUNK_SIZE - 1);

      if (error) {
        console.error('Error fetching paquetes en almacén:', error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < CHUNK_SIZE) break;
      offset += CHUNK_SIZE;
    }
    return allRows.map(mapPaqueteDbRow);
  },

  // Consulta Server-Side de Paquetes Activos bajo custodia (en almacén + en ruta, no entregados)
  async getPaquetesActivos(): Promise<Paquete[]> {
    const CHUNK_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('paquetes')
        .select('*')
        .is('eliminado_en', null)
        .neq('estado_amex', 'entregado')
        .neq('ubicacion_actual', 'Entregado')
        .order('creado_en', { ascending: false })
        .range(offset, offset + CHUNK_SIZE - 1);

      if (error) {
        console.error('Error fetching paquetes activos:', error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < CHUNK_SIZE) break;
      offset += CHUNK_SIZE;
    }
    return allRows.map(mapPaqueteDbRow);
  },

  // Consulta Server-Side de Paquetes filtrados por estado AMEX exacto
  async getPaquetesByEstado(estadoAmex: string): Promise<Paquete[]> {
    const CHUNK_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('paquetes')
        .select('*')
        .is('eliminado_en', null)
        .eq('estado_amex', estadoAmex)
        .order('creado_en', { ascending: false })
        .range(offset, offset + CHUNK_SIZE - 1);

      if (error) {
        console.error(`Error fetching paquetes con estado ${estadoAmex}:`, error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < CHUNK_SIZE) break;
      offset += CHUNK_SIZE;
    }
    return allRows.map(mapPaqueteDbRow);
  },

  // Consulta Server-Side de Todo el Inventario (paginado en lotes hasta el 100%)
  async getAllPaquetes(): Promise<Paquete[]> {
    const CHUNK_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('paquetes')
        .select('*')
        .is('eliminado_en', null)
        .order('creado_en', { ascending: false })
        .range(offset, offset + CHUNK_SIZE - 1);

      if (error) {
        console.error('Error fetching all paquetes:', error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < CHUNK_SIZE) break;
      offset += CHUNK_SIZE;
    }
    return allRows.map(mapPaqueteDbRow);
  },

  // Búsqueda y Paginación Server-Side (RPC en PostgreSQL)
  async searchPaquetesServerSide(
    params: SearchPaquetesServerSideParams = {}
  ): Promise<SearchPaquetesServerSideResult> {
    const { data, error } = await supabase.rpc('buscar_paquetes_servidor', {
      p_search: params.searchTerm?.trim() || '',
      p_ubicacion: params.locationFilter || 'ALL',
      p_estado_amex: params.statusAmexFilter || 'ALL',
      p_shelf_filter: serializeShelfFilter(params.shelfFilter),
      p_floor_filter: params.floorFilter || 'ALL',
      p_package_type: params.packageTypeFilter || 'ALL',
      p_fecha_desde: params.fechaDesde || null,
      p_fecha_hasta: params.fechaHasta || null,
      p_page: params.page || 1,
      p_page_size: params.pageSize || 50,
      p_tipo_entrega: params.deliveryTypeFilter || 'ALL'
    });

    if (error || !data) {
      console.error('Error en búsqueda server-side:', error);
      return {
        paquetes: [],
        total: 0,
        existenciasActivas: 0,
        pesoTotalKg: 0,
        page: params.page || 1,
        pageSize: params.pageSize || 50
      };
    }

    const rawData = data as Record<string, unknown>;
    const paquetesList = Array.isArray(rawData.data)
      ? (rawData.data as Record<string, unknown>[]).map(mapPaqueteDbRow)
      : [];

    return {
      paquetes: paquetesList,
      total: Number(rawData.total || 0),
      existenciasActivas: Number(rawData.existencias_activas || 0),
      pesoTotalKg: Number(rawData.peso_total_kg || 0),
      page: Number(rawData.page || 1),
      pageSize: Number(rawData.page_size || 50)
    };
  }
};

export interface SearchPaquetesServerSideParams {
  searchTerm?: string;
  locationFilter?: string;
  statusAmexFilter?: string;
  shelfFilter?: string | string[];
  floorFilter?: string;
  packageTypeFilter?: string;
  fechaDesde?: string | null;
  fechaHasta?: string | null;
  page?: number;
  pageSize?: number;
  deliveryTypeFilter?: string;
}

export interface SearchPaquetesServerSideResult {
  paquetes: Paquete[];
  total: number;
  existenciasActivas: number;
  pesoTotalKg: number;
  page: number;
  pageSize: number;
}

function mapPaqueteDbRow(row: Record<string, unknown>): Paquete {
  const rawPos = String(
    row.posicion_estante ||
      (row.anaquel && row.piso ? `${row.anaquel}-${row.piso}` : (row.anaquel || 'OFI'))
  );
  const parsed = parseWarehouseLocation(rawPos);
  const anaquel = String(row.anaquel || parsed.anaquel);
  const piso = String(row.piso ?? (parsed.piso || ''));
  const posicion = parsed.posicionEstante;

  return {
    id: String(row.id),
    numeroReciboBodega: String(row.numero_recibo_bodega || ''),
    tracking: String(row.tracking || ''),
    tipoEmpaque: String(row.tipo_empaque || ''),
    numeroFactura: '',
    nombreConsignatario: String(row.nombre_consignatario || ''),
    descripcion: String(row.descripcion || ''),
    pesoKg: row.peso_kg !== null && row.peso_kg !== undefined ? Number(row.peso_kg) : 0,
    ubicacionActual: (row.ubicacion_actual as TipoUbicacion) || 'AmexLince',
    anaquel: String(row.anaquel || anaquel),
    piso: String(row.piso || piso),
    posicionEstante: posicion,
    metodoEntrega: 'CarroAmexDomicilio',
    estadoTib: ((row.estado_tib || row.estado_entrega) as TipoEstadoTib) || 'EnAlmacen',
    estadoEntrega: ((row.estado_tib || row.estado_entrega) as TipoEstadoEntrega) || 'EnAlmacen',
    estadoAmex:
      row.estado_amex === 'recibido' || row.estado_amex === 'listo_recojo'
        ? 'en_almacen'
        : ((row.estado_amex as TipoEstadoAmex) || 'en_almacen'),
    facturaPdfUrl: '',
    tibImagenUrl: row.tib_imagen_url ? String(row.tib_imagen_url) : undefined,
    tibTicketPdfUrl: row.tib_ticket_pdf_url ? String(row.tib_ticket_pdf_url) : undefined,
    tipoEntrega:
      row.tipo_entrega === 'Motorizado'
        ? 'Motorizado o Carro'
        : ((row.tipo_entrega as any) || (row.estado_amex === 'entregado' ? 'Presencial' : undefined)),
    detalleEntrega: row.detalle_entrega ? String(row.detalle_entrega) : undefined,
    usuarioEmail: String(row.usuario_email || ''),
    creadoPor: row.creado_por ? String(row.creado_por) : undefined,
    creadoEn: String(row.creado_en || ''),
    actualizadoEn: String(row.actualizado_en || row.creado_en || '')
  };
}
