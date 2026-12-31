import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser, getUserDisplayName } from '@/lib/auth/guards';
import {
  buildWarehouseLocationCatalog,
  resolveLocationWithCatalog,
} from '@/lib/validations/locations';
import { isValidWr, normalizeWr } from '@/lib/validations/wr';

export const dynamic = 'force-dynamic';

/**
 * GET /api/paquetes/asignacion-masiva?codes=WR1,WR2...
 * Verifica qué códigos existen en la base de datos y cuáles faltan
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const codesParam = searchParams.get('codes') || '';
    if (!codesParam.trim()) {
      return NextResponse.json({ found: [], notFound: [] });
    }

    let cleaned = codesParam.replace(/[/\\|,;–—]+/g, '\n');
    cleaned = cleaned.replace(/\s+-\s*/g, '\n').replace(/\s*-\s+/g, '\n');
    cleaned = cleaned.replace(/(?<=[0-9a-zA-Z])-(?=[a-zA-Z])/g, '\n');
    const rawCodes = Array.from(
      new Set(
        cleaned
          .split(/\s+/)
          .map((c) => normalizeWr(c.replace(/["'()[\]{}]/g, '').trim().toUpperCase()))
          .filter(Boolean)
      )
    );

    if (rawCodes.length === 0) {
      return NextResponse.json({ found: [], notFound: [] });
    }

    const admin = getSupabaseAdmin();

    // Buscar por numero_recibo_bodega o por tracking
    const [byWr, byTrk] = await Promise.all([
      admin
        .from('paquetes')
        .select('id, numero_recibo_bodega, tracking, nombre_consignatario, ubicacion_actual, anaquel, piso, posicion_estante, estado_amex, estado_tib')
        .in('numero_recibo_bodega', rawCodes),
      admin
        .from('paquetes')
        .select('id, numero_recibo_bodega, tracking, nombre_consignatario, ubicacion_actual, anaquel, piso, posicion_estante, estado_amex, estado_tib')
        .in('tracking', rawCodes)
    ]);

    const existingMap = new Map<string, any>();
    (byWr.data || []).forEach((p) => existingMap.set(p.id, p));
    (byTrk.data || []).forEach((p) => existingMap.set(p.id, p));
    const matchedPackages = Array.from(existingMap.values());

    const foundList = matchedPackages.map((p) => ({
      id: p.id,
      numeroReciboBodega: p.numero_recibo_bodega || '',
      tracking: p.tracking || '',
      nombreConsignatario: p.nombre_consignatario || '',
      ubicacionActual: p.ubicacion_actual || 'AmexLince',
      anaquel: p.anaquel || 'A1',
      piso: p.piso || 'P1',
      posicionEstante: p.posicion_estante || `${p.anaquel || 'A1'}-${p.piso || 'P1'}`,
      estadoAmex: p.estado_amex || 'recibido',
      estadoTib: p.estado_tib || 'EnAlmacen'
    }));

    const foundCodesSet = new Set<string>();
    foundList.forEach((p) => {
      if (p.numeroReciboBodega) foundCodesSet.add(p.numeroReciboBodega.toUpperCase());
      if (p.tracking) foundCodesSet.add(p.tracking.toUpperCase());
    });

    const notFound = rawCodes.filter((c) => !foundCodesSet.has(c));

    return NextResponse.json({
      success: true,
      totalEnviados: rawCodes.length,
      totalEncontrados: foundList.length,
      totalNoEncontrados: notFound.length,
      found: foundList,
      notFound,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno al consultar códigos';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/**
 * POST /api/paquetes/asignacion-masiva
 * Ejecuta la actualización o creación (ingreso masivo) de ubicación y estado en bloque
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();
    const {
      codes,
      targetUbicacion = 'AmexLince',
      targetAnaquel = 'A1',
      targetPiso = 'P1',
      targetPosicion,
      targetEstadoAmex = 'recibido',
      motivo = 'Ingreso y Asignación Masiva WMS desde Excel',
      operador,
      autoCreateMissing = true
    } = body;

    if (!codes || !Array.isArray(codes) || codes.length === 0) {
      return NextResponse.json({ error: 'Debes proporcionar al menos un código WR.' }, { status: 400 });
    }

    const cleanCodes = Array.from(
      new Set(
        codes
          .flatMap((c: unknown) => {
            const str = String(c || '');
            let cleaned = str.replace(/[/\\|,;–—]+/g, '\n');
            cleaned = cleaned.replace(/\s+-\s*/g, '\n').replace(/\s*-\s+/g, '\n');
            cleaned = cleaned.replace(/(?<=[0-9a-zA-Z])-(?=[a-zA-Z])/g, '\n');
            return cleaned.split(/\s+/);
          })
          .map((c: string) => normalizeWr(c.replace(/["'()[\]{}]/g, '').trim().toUpperCase()))
          .filter(Boolean)
      )
    );

    if (cleanCodes.length === 0) {
      return NextResponse.json({ error: 'No se detectaron códigos válidos.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    // Atribución estricta al usuario autenticado (nunca confiar en body.operador)
    const userDisplayName = getUserDisplayName(auth.user);
    const userEmail = auth.user.email || 'operador@amexcourier.com';
    const userId = auth.user.id;

    // 1. Localizar los paquetes activos (excluye Papelera)
    const [byWr, byTrk] = await Promise.all([
      admin
        .from('paquetes')
        .select('id, numero_recibo_bodega, tracking, nombre_consignatario, ubicacion_actual, anaquel, piso, posicion_estante, estado_amex')
        .is('eliminado_en', null)
        .in('numero_recibo_bodega', cleanCodes),
      admin
        .from('paquetes')
        .select('id, numero_recibo_bodega, tracking, nombre_consignatario, ubicacion_actual, anaquel, piso, posicion_estante, estado_amex')
        .is('eliminado_en', null)
        .in('tracking', cleanCodes)
    ]);

    const existingMap = new Map<string, any>();
    (byWr.data || []).forEach((p) => existingMap.set(p.id, p));
    (byTrk.data || []).forEach((p) => existingMap.set(p.id, p));
    const paquetesToUpdate = Array.from(existingMap.values());

    const foundCodesSet = new Set<string>();
    paquetesToUpdate.forEach((p) => {
      if (p.numero_recibo_bodega) foundCodesSet.add(p.numero_recibo_bodega.toUpperCase());
      if (p.tracking) foundCodesSet.add(p.tracking.toUpperCase());
    });
    const missingCodes = cleanCodes.filter((c) => !foundCodesSet.has(c));

    // Validar formato estricto de códigos nuevos antes de intentar insertarlos en base de datos
    if (autoCreateMissing && missingCodes.length > 0) {
      const invalidMissing = missingCodes.filter((c) => !isValidWr(c));
      if (invalidMissing.length > 0) {
        return NextResponse.json(
          {
            error: `Se detectaron ${invalidMissing.length} código(s) con formato no admitido (deben tener 11 caracteres y empezar por WR, ej. WR000481893). Códigos observados: ${invalidMissing.slice(0, 5).join(', ')}${invalidMissing.length > 5 ? '...' : ''}`
          },
          { status: 400 }
        );
      }
    }

    // Si no hay existentes y no se permite auto-crear los no encontrados
    if (paquetesToUpdate.length === 0 && (!autoCreateMissing || missingCodes.length === 0)) {
      return NextResponse.json({
        success: false,
        totalEnviados: cleanCodes.length,
        totalActualizados: 0,
        mensaje: 'Ninguno de los códigos existe en el sistema y la opción de auto-creación está inactiva.',
        noEncontrados: cleanCodes
      }, { status: 404 });
    }

    // Consultar catálogo dinámico de Configuración (`estanterias_posiciones`)
    const { data: posRows, error: posErr } = await admin
      .from('estanterias_posiciones')
      .select('id, codigo_estante, nivel_piso, codigo_posicion, zona_tipo, descripcion')
      .is('eliminado_en', null);

    if (posErr) {
      return NextResponse.json(
        { error: `Error consultando catálogo de ubicaciones: ${posErr.message}` },
        { status: 500 }
      );
    }

    const locationCatalog = buildWarehouseLocationCatalog(posRows || []);
    const rawTarget =
      targetPosicion ||
      (targetPiso && String(targetPiso).toUpperCase() !== 'N/A'
        ? `${targetAnaquel}-${targetPiso}`
        : targetAnaquel);

    const resolvedTarget = resolveLocationWithCatalog(rawTarget, locationCatalog);
    if (locationCatalog.size > 0 && !resolvedTarget.isValid) {
      return NextResponse.json(
        {
          error: `La ubicación "${resolvedTarget.posicionEstante}" no existe en Configuración de Almacén. Créala primero en Configuración antes de asignar.`
        },
        { status: 400 }
      );
    }

    const resolvedAnaquel = resolvedTarget.anaquel;
    const resolvedPiso = resolvedTarget.piso;
    const finalPosicion = resolvedTarget.posicionEstante;

    const nowIso = new Date().toISOString();
    let totalActualizados = 0;
    let totalCreados = 0;

    // 2. Actualizar paquetes existentes
    if (paquetesToUpdate.length > 0) {
      const ids = paquetesToUpdate.map((p) => p.id);
      const updateData: Record<string, any> = {
        ubicacion_actual: targetUbicacion,
        anaquel: resolvedAnaquel,
        piso: resolvedPiso,
        posicion_estante: finalPosicion,
        actualizado_en: nowIso
      };

      const normalizedTargetEstadoAmex =
        targetEstadoAmex === 'listo_recojo' || targetEstadoAmex === 'recibido'
          ? 'en_almacen'
          : targetEstadoAmex;

      if (normalizedTargetEstadoAmex && normalizedTargetEstadoAmex !== 'mantener') {
        updateData.estado_amex = normalizedTargetEstadoAmex;
      }

      const { error: updErr } = await admin
        .from('paquetes')
        .update(updateData)
        .in('id', ids);

      if (updErr) {
        console.error('Error actualizando paquetes existentes en lote:', updErr);
        return NextResponse.json({ error: `Error al actualizar existentes: ${updErr.message}` }, { status: 500 });
      }

      totalActualizados = ids.length;

      // Registrar kardex para actualizados
      const kardexRows = paquetesToUpdate.map((p) => {
        const origen = `${p.ubicacion_actual || 'AmexLince'} (${p.posicion_estante || 'S/U'})`;
        const destino = `${targetUbicacion} (${finalPosicion})`;
        return {
          paquete_id: p.id,
          codigo_paquete: p.numero_recibo_bodega || p.tracking || 'S/N',
          consignatario: p.nombre_consignatario || 'Cliente AMEX',
          origen_descripcion: origen,
          destino_descripcion: destino,
          tipo_movimiento: 'REUBICACION_MASIVA_EXCEL',
          motivo: `${motivo}${targetEstadoAmex && targetEstadoAmex !== 'mantener' ? ` [Estado: ${targetEstadoAmex}]` : ''}`,
          usuario_operador: userDisplayName,
          usuario_email: userEmail,
          usuario_id: userId,
          creado_en: nowIso
        };
      });

      const chunkSize = 50;
      for (let i = 0; i < kardexRows.length; i += chunkSize) {
        await admin.from('movimientos_kardex').insert(kardexRows.slice(i, i + chunkSize));
      }
    }

    // 3. Crear / Ingresar códigos que no existan previamente
    if (autoCreateMissing && missingCodes.length > 0) {
      const newRows = missingCodes.map((code) => ({
        numero_recibo_bodega: code,
        tracking: null,
        nombre_consignatario: null,
        tipo_empaque: null,
        descripcion: 'Mercadería General',
        peso_kg: null,
        ubicacion_actual: targetUbicacion || 'AmexLince',
        anaquel: resolvedAnaquel,
        piso: resolvedPiso,
        posicion_estante: finalPosicion,
        estado_amex:
          targetEstadoAmex && targetEstadoAmex !== 'mantener'
            ? (targetEstadoAmex === 'listo_recojo' || targetEstadoAmex === 'recibido' ? 'en_almacen' : targetEstadoAmex)
            : 'en_almacen',
        usuario_email: userEmail,
        creado_por: userId,
        creado_en: nowIso,
        actualizado_en: nowIso
      }));

      const chunkSize = 50;
      const insertedPkgs: Array<{ id: string; numero_recibo_bodega: string }> = [];

      for (let i = 0; i < newRows.length; i += chunkSize) {
        const chunk = newRows.slice(i, i + chunkSize);
        const { data: insertedChunk, error: insErr } = await admin
          .from('paquetes')
          .insert(chunk)
          .select('id, numero_recibo_bodega');

        if (insErr) {
          console.error('Error insertando paquetes nuevos:', insErr);
          return NextResponse.json({ error: `Error creando paquetes: ${insErr.message}` }, { status: 500 });
        }

        if (insertedChunk) {
          insertedPkgs.push(...insertedChunk);
        }
      }

      totalCreados = insertedPkgs.length;

      // Registrar kardex para nuevos ingresos
      const newKardexRows = insertedPkgs.map((p) => ({
        paquete_id: p.id,
        codigo_paquete: p.numero_recibo_bodega,
        consignatario: null,
        origen_descripcion: 'INGRESO BODEGA / EXCEL',
        destino_descripcion: `${targetUbicacion} (${finalPosicion})`,
        tipo_movimiento: 'INGRESO_MASIVO_EXCEL',
        motivo: `${motivo} [Nuevo Ingreso Masivo]`,
        usuario_operador: userDisplayName,
        usuario_email: userEmail,
        usuario_id: userId,
        creado_en: nowIso
      }));

      for (let i = 0; i < newKardexRows.length; i += chunkSize) {
        await admin.from('movimientos_kardex').insert(newKardexRows.slice(i, i + chunkSize));
      }
    }

    const totalProcesados = totalActualizados + totalCreados;

    return NextResponse.json({
      success: true,
      totalEnviados: cleanCodes.length,
      totalActualizados,
      totalCreados,
      totalProcesados,
      ubicacionAsignada: finalPosicion,
      mensaje: `✓ Proceso exitoso: Se asignó la ubicación ${finalPosicion} a ${totalProcesados} paquete(s) (${totalActualizados} actualizados, ${totalCreados} nuevos ingresados).`
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno al procesar asignación masiva';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
