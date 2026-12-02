-- Migración: Retiro del Estado Operativo AMEX 'listo_recojo' (Unificado a 'en_almacen')
-- Fecha: 2026-12-02

-- 1. Reclasificar cualquier paquete existente con estado_amex = 'listo_recojo' a 'en_almacen'
UPDATE public.paquetes
SET estado_amex = 'en_almacen',
    actualizado_en = now()
WHERE LOWER(TRIM(COALESCE(estado_amex, ''))) IN ('listo_recojo', 'listorecojo');

-- 2. Actualizar RPC sync_scanner_batch_v2 para normalizar 'listo_recojo' y 'recibido' a 'en_almacen'
CREATE OR REPLACE FUNCTION public.sync_scanner_batch_v2(
  p_items JSONB,
  p_operador_nombre TEXT DEFAULT 'Operador Logístico AMEX',
  p_operador_email TEXT DEFAULT NULL,
  p_operador_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_code TEXT;
  v_format TEXT;
  v_location TEXT;
  v_anaquel TEXT;
  v_piso TEXT;
  v_workflow TEXT;
  v_consignatario TEXT;
  v_estado_amex TEXT;
  v_log_id TEXT;
  v_pkg_id UUID;
  v_pkg_wr TEXT;
  v_now TIMESTAMPTZ := now();
  v_synced_ids TEXT[] := ARRAY[]::TEXT[];
  v_updated_count INT := 0;
  v_inserted_count INT := 0;
  v_dash_pos INT;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'El lote de escaneo está vacío',
      'synced_ids', ARRAY[]::TEXT[],
      'updated_count', 0,
      'inserted_count', 0
    );
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_log_id := v_item->>'id';
    v_code := UPPER(TRIM(COALESCE(v_item->>'code', '')));
    v_format := COALESCE(v_item->>'format', 'CODE_128');
    v_workflow := COALESCE(v_item->>'workflow', 'slotting');
    v_location := COALESCE(v_item->>'location', 'REC');
    v_consignatario := COALESCE(v_item->>'nombreConsignatario', '');

    -- Normalizar estado AMEX: reemplazar valores retirados ('recibido', 'listo_recojo') por 'en_almacen'
    v_estado_amex := TRIM(COALESCE(v_item->>'estadoAmex', ''));
    IF v_estado_amex = '' OR LOWER(v_estado_amex) IN ('recibido', 'listo_recojo', 'listorecojo') THEN
      v_estado_amex := 'en_almacen';
    END IF;

    IF v_code = '' THEN
      CONTINUE;
    END IF;

    -- Extraer anaquel y piso si están presentes o parsear de location
    v_anaquel := v_item->>'anaquel';
    v_piso := v_item->>'piso';
    IF v_anaquel IS NULL OR v_piso IS NULL THEN
      v_dash_pos := POSITION('-' IN v_location);
      IF v_dash_pos > 0 THEN
        v_anaquel := SUBSTRING(v_location FROM 1 FOR v_dash_pos - 1);
        v_piso := SUBSTRING(v_location FROM v_dash_pos + 1);
      ELSE
        v_anaquel := v_location;
        v_piso := 'P1';
      END IF;
    END IF;

    -- 1. Buscar si el paquete ya existe (por WR o tracking)
    SELECT id, numero_recibo_bodega, nombre_consignatario
    INTO v_pkg_id, v_pkg_wr, v_consignatario
    FROM public.paquetes
    WHERE numero_recibo_bodega = v_code OR tracking = v_code
    ORDER BY creado_en DESC
    LIMIT 1;

    IF v_pkg_id IS NOT NULL THEN
      -- Actualizar paquete existente
      UPDATE public.paquetes
      SET
        anaquel = v_anaquel,
        piso = v_piso,
        posicion_estante = v_location,
        ubicacion_actual = 'AmexLince',
        estado_amex = CASE
          WHEN LOWER(COALESCE(v_estado_amex, estado_amex)) IN ('recibido', 'listo_recojo', 'listorecojo') THEN 'en_almacen'
          ELSE COALESCE(v_estado_amex, estado_amex, 'en_almacen')
        END,
        usuario_email = COALESCE(p_operador_email, usuario_email),
        eliminado_en = NULL,
        motivo_eliminacion = NULL,
        eliminado_por = NULL,
        actualizado_en = v_now
      WHERE id = v_pkg_id;

      v_updated_count := v_updated_count + 1;
    ELSE
      -- Insertar nuevo paquete con columna 'tracking' y sin dni_consignatario
      v_pkg_wr := CASE WHEN v_code LIKE 'WR%' THEN v_code ELSE 'WR' || RIGHT(v_code, 6) END;

      INSERT INTO public.paquetes (
        numero_recibo_bodega,
        tracking,
        tipo_empaque,
        nombre_consignatario,
        descripcion,
        peso_kg,
        ubicacion_actual,
        anaquel,
        piso,
        posicion_estante,
        estado_amex,
        usuario_email,
        creado_por,
        eliminado_en,
        creado_en
      ) VALUES (
        v_pkg_wr,
        CASE WHEN v_code LIKE 'WR%' THEN '' ELSE v_code END,
        NULL,
        CASE WHEN v_consignatario = '' THEN NULL ELSE v_consignatario END,
        'Mercadería ingresada por Escáner',
        NULL,
        'AmexLince',
        v_anaquel,
        v_piso,
        v_location,
        v_estado_amex,
        p_operador_email,
        p_operador_id,
        NULL,
        v_now
      )
      RETURNING id INTO v_pkg_id;

      v_inserted_count := v_inserted_count + 1;
    END IF;

    -- 2. Historial de trazabilidad
    INSERT INTO public.historial_trazabilidad (
      paquete_id,
      ubicacion,
      descripcion_evento,
      usuario_operador,
      fecha_hora
    ) VALUES (
      v_pkg_id,
      v_location,
      'Escaneado confirmado (Estado AMEX: ' || v_estado_amex || ') clasificado a: ' || v_location,
      p_operador_nombre,
      v_now
    );

    -- 3. Movimientos Kardex
    INSERT INTO public.movimientos_kardex (
      paquete_id,
      codigo_paquete,
      consignatario,
      origen_descripcion,
      destino_descripcion,
      tipo_movimiento,
      motivo,
      usuario_operador,
      usuario_email,
      usuario_id,
      creado_en
    ) VALUES (
      v_pkg_id,
      v_pkg_wr,
      CASE WHEN v_consignatario = '' THEN NULL ELSE v_consignatario END,
      'INGRESO_ESCÁNER',
      'AmexLince (' || v_location || ')',
      'ESCANEO_SLOTTING',
      'Ingreso operativo de bulto mediante Escáner Móvil (Estado AMEX: ' || v_estado_amex || ')',
      p_operador_nombre,
      p_operador_email,
      p_operador_id,
      v_now
    );

    -- 4. Log de auditoría de escaneo
    INSERT INTO public.escaneos_log (
      paquete_id,
      codigo_leido,
      formato,
      ubicacion_asignada,
      operador_nombre,
      operador_email,
      operador_id,
      workflow,
      sincronizado,
      creado_en
    ) VALUES (
      v_pkg_id,
      v_code,
      v_format,
      v_location,
      p_operador_nombre,
      p_operador_email,
      p_operador_id,
      v_workflow,
      true,
      v_now
    );

    IF v_log_id IS NOT NULL THEN
      v_synced_ids := array_append(v_synced_ids, v_log_id);
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'synced_ids', v_synced_ids,
    'updated_count', v_updated_count,
    'inserted_count', v_inserted_count
  );
END;
$$;

-- 3. Actualizar RPC buscar_paquetes_servidor para incluir registros legados en 'en_almacen'
CREATE OR REPLACE FUNCTION public.buscar_paquetes_servidor(
  p_search TEXT DEFAULT '',
  p_ubicacion TEXT DEFAULT 'ALL',
  p_estado_amex TEXT DEFAULT 'ALL',
  p_shelf_filter TEXT DEFAULT 'ALL',
  p_floor_filter TEXT DEFAULT 'ALL',
  p_package_type TEXT DEFAULT 'ALL',
  p_fecha_desde TIMESTAMPTZ DEFAULT NULL,
  p_fecha_hasta TIMESTAMPTZ DEFAULT NULL,
  p_page INT DEFAULT 1,
  p_page_size INT DEFAULT 50,
  p_tipo_entrega TEXT DEFAULT 'ALL'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offset INT := GREATEST(0, (p_page - 1) * p_page_size);
  v_total BIGINT := 0;
  v_existencias_activas BIGINT := 0;
  v_peso_total NUMERIC := 0;
  v_data JSONB := '[]'::JSONB;
  v_search_clean TEXT := TRIM(p_search);
BEGIN
  -- 1. Métricas globales de existencias (bultos activos en almacén excluyendo entregados)
  SELECT
    COUNT(*),
    COALESCE(SUM(COALESCE(peso_kg, 0)), 0)
  INTO
    v_existencias_activas,
    v_peso_total
  FROM public.paquetes
  WHERE eliminado_en IS NULL
    AND estado_amex != 'entregado'
    AND ubicacion_actual != 'Entregado';

  -- 2. Conteo de registros que cumplen los filtros actuales de la búsqueda
  SELECT COUNT(*)
  INTO v_total
  FROM public.paquetes p
  WHERE p.eliminado_en IS NULL
    AND (p_ubicacion = 'ALL' OR p.ubicacion_actual = p_ubicacion)
    AND (
      p_estado_amex = 'ALL'
      OR (p_estado_amex = 'en_almacen' AND p.estado_amex IN ('en_almacen', 'recibido', 'listo_recojo'))
      OR p.estado_amex = p_estado_amex
    )
    AND (
      p_tipo_entrega = 'ALL'
      OR p.tipo_entrega = p_tipo_entrega
    )
    AND (
      p_shelf_filter = 'ALL'
      OR (p_shelf_filter = 'OFI' AND (p.posicion_estante LIKE 'OFI%' OR p.anaquel = 'OFI'))
      OR (p_shelf_filter = 'REC' AND (p.posicion_estante LIKE 'REC%' OR (p.posicion_estante IS NULL AND p.anaquel IS NULL)))
      OR (p_shelf_filter = 'DSP' AND (p.posicion_estante LIKE 'DSP%' OR p.anaquel = 'DSP'))
      OR (p.posicion_estante LIKE p_shelf_filter || '%' OR p.anaquel = p_shelf_filter)
    )
    AND (
      p_floor_filter = 'ALL'
      OR p.posicion_estante LIKE '%' || p_floor_filter || '%'
      OR p.piso = p_floor_filter
    )
    AND (p_package_type = 'ALL' OR p.tipo_empaque = p_package_type)
    AND (p_fecha_desde IS NULL OR p.creado_en >= p_fecha_desde)
    AND (p_fecha_hasta IS NULL OR p.creado_en <= p_fecha_hasta)
    AND (
      v_search_clean = ''
      OR (
        coalesce(p.numero_recibo_bodega, '') || ' ' ||
        coalesce(p.tracking, '') || ' ' ||
        coalesce(p.nombre_consignatario, '')
      ) ILIKE '%' || v_search_clean || '%'
    );

  -- 3. Obtener únicamente la página solicitada (ej: 50 filas)
  SELECT COALESCE(jsonb_agg(row_to_json(sub)), '[]'::JSONB)
  INTO v_data
  FROM (
    SELECT p.*
    FROM public.paquetes p
    WHERE p.eliminado_en IS NULL
      AND (p_ubicacion = 'ALL' OR p.ubicacion_actual = p_ubicacion)
      AND (
        p_estado_amex = 'ALL'
        OR (p_estado_amex = 'en_almacen' AND p.estado_amex IN ('en_almacen', 'recibido', 'listo_recojo'))
        OR p.estado_amex = p_estado_amex
      )
      AND (
        p_tipo_entrega = 'ALL'
        OR p.tipo_entrega = p_tipo_entrega
      )
      AND (
        p_shelf_filter = 'ALL'
        OR (p_shelf_filter = 'OFI' AND (p.posicion_estante LIKE 'OFI%' OR p.anaquel = 'OFI'))
        OR (p_shelf_filter = 'REC' AND (p.posicion_estante LIKE 'REC%' OR (p.posicion_estante IS NULL AND p.anaquel IS NULL)))
        OR (p_shelf_filter = 'DSP' AND (p.posicion_estante LIKE 'DSP%' OR p.anaquel = 'DSP'))
        OR (p.posicion_estante LIKE p_shelf_filter || '%' OR p.anaquel = p_shelf_filter)
      )
      AND (
        p_floor_filter = 'ALL'
        OR p.posicion_estante LIKE '%' || p_floor_filter || '%'
        OR p.piso = p_floor_filter
      )
      AND (p_package_type = 'ALL' OR p.tipo_empaque = p_package_type)
      AND (p_fecha_desde IS NULL OR p.creado_en >= p_fecha_desde)
      AND (p_fecha_hasta IS NULL OR p.creado_en <= p_fecha_hasta)
      AND (
        v_search_clean = ''
        OR (
          coalesce(p.numero_recibo_bodega, '') || ' ' ||
          coalesce(p.tracking, '') || ' ' ||
          coalesce(p.nombre_consignatario, '')
        ) ILIKE '%' || v_search_clean || '%'
      )
    ORDER BY p.creado_en DESC
    LIMIT p_page_size
    OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object(
    'success', true,
    'total', v_total,
    'existencias_activas', v_existencias_activas,
    'peso_total_kg', v_peso_total,
    'page', p_page,
    'page_size', p_page_size,
    'data', v_data
  );
END;
$$;
