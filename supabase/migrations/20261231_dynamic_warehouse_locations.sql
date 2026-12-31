-- ==============================================================================
-- Migración: Catálogo Dinámico Universal de Ubicaciones WMS
-- Convierte `public.estanterias_posiciones` en la Única Fuente de Verdad (SSOT)
-- para anaqueles con pisos y zonas directas sin pisos (`nivel_piso = 'N/A'`).
-- ==============================================================================

-- 1. Unicidad de códigos activos (permite múltiples filas en papelera si se recrea)
CREATE UNIQUE INDEX IF NOT EXISTS uq_estanterias_posiciones_codigo_activo
  ON public.estanterias_posiciones (UPPER(codigo_posicion))
  WHERE eliminado_en IS NULL;

-- 2. Resolver canónico dinámico contra `estanterias_posiciones`
CREATE OR REPLACE FUNCTION public.resolver_ubicacion_wms_catalogo(
  p_raw_loc TEXT,
  p_anaquel TEXT DEFAULT NULL,
  p_piso TEXT DEFAULT NULL
)
RETURNS TABLE (
  existe BOOLEAN,
  codigo_posicion TEXT,
  anaquel TEXT,
  piso TEXT,
  es_sin_nivel BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_loc TEXT := UPPER(TRIM(COALESCE(p_raw_loc, '')));
  v_ana TEXT := UPPER(TRIM(COALESCE(p_anaquel, '')));
  v_pis TEXT := UPPER(TRIM(COALESCE(p_piso, '')));
  v_base TEXT;
  v_rec RECORD;
BEGIN
  v_loc := REGEXP_REPLACE(v_loc, '\s+', '-', 'g');
  v_ana := REGEXP_REPLACE(v_ana, '\s+', '-', 'g');

  IF v_loc = '' AND v_ana <> '' THEN
    IF v_pis IN ('', 'N/A', 'NA') THEN
      v_loc := v_ana;
    ELSE
      v_loc := v_ana || '-' || v_pis;
    END IF;
  END IF;

  IF v_loc = '' THEN
    v_loc := 'OFI';
  END IF;

  -- Alias históricos preservados
  IF v_loc IN ('REC', 'RECEPCION', 'OFI-P1') OR v_loc LIKE 'REC-%' THEN
    v_loc := 'OFI';
  ELSIF v_loc IN ('DSP', 'DESPACHO') OR v_loc LIKE 'DSP-P%' THEN
    v_loc := 'DSP-Z1';
  END IF;

  -- Coincidencia exacta en catálogo activo
  SELECT ep.codigo_posicion, ep.codigo_estante, ep.nivel_piso
  INTO v_rec
  FROM public.estanterias_posiciones ep
  WHERE ep.eliminado_en IS NULL
    AND UPPER(ep.codigo_posicion) = v_loc
  LIMIT 1;

  -- Tolerancia de sufijo accidental -P1..-Pn sobre zonas directas sin nivel
  IF NOT FOUND AND v_loc ~ '^.+-P[0-9]+$' THEN
    v_base := REGEXP_REPLACE(v_loc, '-P[0-9]+$', '');
    SELECT ep.codigo_posicion, ep.codigo_estante, ep.nivel_piso
    INTO v_rec
    FROM public.estanterias_posiciones ep
    WHERE ep.eliminado_en IS NULL
      AND UPPER(ep.codigo_posicion) = v_base
      AND UPPER(COALESCE(ep.nivel_piso, 'N/A')) = 'N/A'
    LIMIT 1;
  END IF;

  IF FOUND THEN
    IF UPPER(COALESCE(v_rec.nivel_piso, 'N/A')) IN ('', 'N/A', 'NA') THEN
      RETURN QUERY SELECT
        TRUE,
        UPPER(v_rec.codigo_posicion),
        UPPER(v_rec.codigo_posicion),
        NULL::TEXT,
        TRUE;
    ELSE
      RETURN QUERY SELECT
        TRUE,
        UPPER(v_rec.codigo_posicion),
        UPPER(v_rec.codigo_estante),
        UPPER(v_rec.nivel_piso),
        FALSE;
    END IF;
    RETURN;
  END IF;

  -- Reserva de sistema: TRANSITO
  IF v_loc = 'TRANSITO' THEN
    RETURN QUERY SELECT TRUE, 'TRANSITO'::TEXT, 'TRANSITO'::TEXT, NULL::TEXT, TRUE;
    RETURN;
  END IF;

  -- No encontrada en el catálogo activo
  IF v_loc ~ '^.+-P[0-9]+$' THEN
    RETURN QUERY SELECT
      FALSE,
      v_loc,
      REGEXP_REPLACE(v_loc, '-P[0-9]+$', ''),
      SUBSTRING(v_loc FROM '-(P[0-9]+)$'),
      FALSE;
  ELSE
    RETURN QUERY SELECT
      FALSE,
      v_loc,
      v_loc,
      NULL::TEXT,
      TRUE;
  END IF;
END;
$$;

-- 3. Trigger dinámico en `paquetes`
CREATE OR REPLACE FUNCTION public.trg_normalizar_ubicacion_paquete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_res RECORD;
  v_input TEXT;
BEGIN
  v_input := COALESCE(NULLIF(TRIM(NEW.posicion_estante), ''), NULLIF(TRIM(NEW.anaquel), ''));
  IF v_input IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_res
  FROM public.resolver_ubicacion_wms_catalogo(NEW.posicion_estante, NEW.anaquel, NEW.piso);

  IF v_res.existe THEN
    NEW.posicion_estante := v_res.codigo_posicion;
    NEW.anaquel := v_res.anaquel;
    NEW.piso := v_res.piso;
  ELSE
    -- Solo aplicar alias legados si no existe en catálogo aún
    IF UPPER(TRIM(v_input)) IN ('DSP', 'DESPACHO') OR UPPER(TRIM(v_input)) LIKE 'DSP-P%' THEN
      NEW.anaquel := 'DSP-Z1';
      NEW.posicion_estante := 'DSP-Z1';
      NEW.piso := NULL;
    ELSIF UPPER(TRIM(v_input)) IN ('REC', 'RECEPCION', 'OFI-P1') OR UPPER(TRIM(v_input)) LIKE 'REC-%' THEN
      NEW.anaquel := 'OFI';
      NEW.posicion_estante := 'OFI';
      NEW.piso := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Trigger dinámico en `escaneos_log`
CREATE OR REPLACE FUNCTION public.trg_normalizar_escaneos_log_ubicacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_res RECORD;
BEGIN
  IF NEW.ubicacion IS NULL OR TRIM(NEW.ubicacion) = '' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_res
  FROM public.resolver_ubicacion_wms_catalogo(NEW.ubicacion, NULL, NULL);

  IF v_res.existe THEN
    NEW.ubicacion := v_res.codigo_posicion;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. RPC `asignar_ubicacion_paquete` validando estrictamente contra Configuración
CREATE OR REPLACE FUNCTION public.asignar_ubicacion_paquete(
  p_codigo TEXT,
  p_nueva_ubicacion TEXT,
  p_anaquel TEXT DEFAULT NULL::TEXT,
  p_piso TEXT DEFAULT NULL::TEXT,
  p_operador_nombre TEXT DEFAULT 'Operador Logístico AMEX'::TEXT,
  p_operador_email TEXT DEFAULT NULL::TEXT,
  p_operador_id UUID DEFAULT NULL::UUID,
  p_tipo_movimiento TEXT DEFAULT 'REASIGNACION_WMS'::TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_code TEXT;
  v_res RECORD;
  v_pkg_id UUID;
  v_wr TEXT;
  v_tracking TEXT;
  v_consignatario TEXT;
  v_old_loc TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  v_code := UPPER(TRIM(COALESCE(p_codigo, '')));
  IF v_code = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'El código de paquete no puede estar vacío');
  END IF;

  SELECT * INTO v_res
  FROM public.resolver_ubicacion_wms_catalogo(p_nueva_ubicacion, p_anaquel, p_piso);

  IF NOT v_res.existe THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'La ubicación "' || v_res.codigo_posicion || '" no existe en Configuración de Almacén. Créala primero antes de asignar.'
    );
  END IF;

  SELECT id, numero_recibo_bodega, tracking, nombre_consignatario, posicion_estante
  INTO v_pkg_id, v_wr, v_tracking, v_consignatario, v_old_loc
  FROM public.paquetes
  WHERE numero_recibo_bodega = v_code OR tracking = v_code
  ORDER BY creado_en DESC
  LIMIT 1;

  IF v_pkg_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Paquete no encontrado en el sistema con el código ' || v_code
    );
  END IF;

  UPDATE public.paquetes
  SET
    anaquel = v_res.anaquel,
    piso = v_res.piso,
    posicion_estante = v_res.codigo_posicion,
    ubicacion_actual = 'AmexLince',
    estado_amex = 'en_almacen',
    actualizado_en = v_now,
    eliminado_en = NULL
  WHERE id = v_pkg_id;

  INSERT INTO public.movimientos_ubicacion (
    paquete_id,
    numero_recibo_bodega,
    tracking,
    ubicacion_anterior,
    nueva_ubicacion,
    anaquel,
    piso,
    usuario_id,
    usuario_nombre,
    usuario_email,
    tipo_movimiento,
    creado_en
  ) VALUES (
    v_pkg_id,
    v_wr,
    v_tracking,
    COALESCE(v_old_loc, 'Sin Ubicación'),
    v_res.codigo_posicion,
    v_res.anaquel,
    v_res.piso,
    p_operador_id,
    p_operador_nombre,
    p_operador_email,
    p_tipo_movimiento,
    v_now
  );

  INSERT INTO public.historial_trazabilidad (
    paquete_id,
    ubicacion,
    descripcion_evento,
    usuario_operador,
    fecha_hora
  ) VALUES (
    v_pkg_id,
    v_res.codigo_posicion,
    'Ubicación reasignada de ' || COALESCE(v_old_loc, 'Sin Asignar') || ' a ' || v_res.codigo_posicion || ' (' || p_tipo_movimiento || ')',
    p_operador_nombre,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'paquete_id', v_pkg_id,
    'numero_recibo_bodega', v_wr,
    'ubicacion_anterior', COALESCE(v_old_loc, 'Sin Ubicación'),
    'nueva_ubicacion', v_res.codigo_posicion,
    'mensaje', 'Ubicación actualizada correctamente'
  );
END;
$function$;

-- 6. RPC `buscar_paquetes_servidor` evitando colisión de prefijos con guion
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offset INT := GREATEST(0, (p_page - 1) * p_page_size);
  v_total BIGINT := 0;
  v_existencias_activas BIGINT := 0;
  v_peso_total NUMERIC := 0;
  v_data JSONB := '[]'::JSONB;
  v_search_clean TEXT := TRIM(COALESCE(p_search, ''));
  v_shelf_raw TEXT := TRIM(COALESCE(p_shelf_filter, 'ALL'));
  v_shelf_filters TEXT[] := NULL;
BEGIN
  IF v_shelf_raw <> '' AND UPPER(v_shelf_raw) <> 'ALL' THEN
    SELECT array_agg(DISTINCT UPPER(TRIM(token)))
    INTO v_shelf_filters
    FROM unnest(string_to_array(v_shelf_raw, ',')) AS token
    WHERE TRIM(token) <> '' AND UPPER(TRIM(token)) <> 'ALL';

    IF v_shelf_filters IS NOT NULL AND array_length(v_shelf_filters, 1) IS NULL THEN
      v_shelf_filters := NULL;
    END IF;
  END IF;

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
      OR (p_tipo_entrega IN ('Motorizado o Carro', 'Motorizado') AND p.tipo_entrega IN ('Motorizado o Carro', 'Motorizado'))
      OR p.tipo_entrega = p_tipo_entrega
    )
    AND (
      v_shelf_filters IS NULL
      OR EXISTS (
        SELECT 1
        FROM unnest(v_shelf_filters) AS sf
        WHERE
          (sf = 'OFI' AND (UPPER(COALESCE(p.posicion_estante, '')) IN ('OFI', 'REC', 'OFI-P1') OR UPPER(COALESCE(p.posicion_estante, '')) LIKE 'REC-%' OR UPPER(COALESCE(p.anaquel, '')) IN ('OFI', 'REC')))
          OR (sf = 'DSP-Z1' AND (UPPER(COALESCE(p.posicion_estante, '')) IN ('DSP-Z1', 'DSP', 'DESPACHO') OR UPPER(COALESCE(p.posicion_estante, '')) LIKE 'DSP-P%' OR UPPER(COALESCE(p.anaquel, '')) IN ('DSP-Z1', 'DSP')))
          OR (
            UPPER(COALESCE(p.anaquel, '')) = sf
            OR UPPER(COALESCE(p.posicion_estante, '')) = sf
            OR UPPER(COALESCE(p.posicion_estante, '')) ~ ('^' || REGEXP_REPLACE(sf, '([.*+?^${}()|[\]\\])', '\\\1', 'g') || '-P[0-9]+$')
          )
      )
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
        OR (p_tipo_entrega IN ('Motorizado o Carro', 'Motorizado') AND p.tipo_entrega IN ('Motorizado o Carro', 'Motorizado'))
        OR p.tipo_entrega = p_tipo_entrega
      )
      AND (
        v_shelf_filters IS NULL
        OR EXISTS (
          SELECT 1
          FROM unnest(v_shelf_filters) AS sf
          WHERE
            (sf = 'OFI' AND (UPPER(COALESCE(p.posicion_estante, '')) IN ('OFI', 'REC', 'OFI-P1') OR UPPER(COALESCE(p.posicion_estante, '')) LIKE 'REC-%' OR UPPER(COALESCE(p.anaquel, '')) IN ('OFI', 'REC')))
            OR (sf = 'DSP-Z1' AND (UPPER(COALESCE(p.posicion_estante, '')) IN ('DSP-Z1', 'DSP', 'DESPACHO') OR UPPER(COALESCE(p.posicion_estante, '')) LIKE 'DSP-P%' OR UPPER(COALESCE(p.anaquel, '')) IN ('DSP-Z1', 'DSP')))
            OR (
              UPPER(COALESCE(p.anaquel, '')) = sf
              OR UPPER(COALESCE(p.posicion_estante, '')) = sf
              OR UPPER(COALESCE(p.posicion_estante, '')) ~ ('^' || REGEXP_REPLACE(sf, '([.*+?^${}()|[\]\\])', '\\\1', 'g') || '-P[0-9]+$')
            )
        )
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

-- 7. RPC transaccional `renombrar_ubicacion_wms` (edición y cascada a paquetes activos)
CREATE OR REPLACE FUNCTION public.renombrar_ubicacion_wms(
  p_posicion_id UUID,
  p_nuevo_codigo_estante TEXT,
  p_nuevo_nivel_piso TEXT DEFAULT 'N/A',
  p_nueva_zona_tipo TEXT DEFAULT 'ALMACENAJE',
  p_capacidad_max INT DEFAULT 40,
  p_peso_max NUMERIC DEFAULT 150,
  p_descripcion TEXT DEFAULT '',
  p_operador TEXT DEFAULT 'Administrador WMS'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cur RECORD;
  v_new_estante TEXT;
  v_new_piso TEXT;
  v_new_pos TEXT;
  v_pkg_piso TEXT;
  v_now TIMESTAMPTZ := now();
  v_updated_pkgs INT := 0;
  v_pkg RECORD;
BEGIN
  SELECT * INTO v_cur
  FROM public.estanterias_posiciones
  WHERE id = p_posicion_id AND eliminado_en IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Posición no encontrada o eliminada.');
  END IF;

  v_new_estante := UPPER(TRIM(REGEXP_REPLACE(COALESCE(p_nuevo_codigo_estante, ''), '\s+', '-', 'g')));
  v_new_piso := UPPER(TRIM(COALESCE(p_nuevo_nivel_piso, 'N/A')));

  IF v_new_estante = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'El código de ubicación es obligatorio.');
  END IF;

  IF v_new_piso IN ('', 'N/A', 'NA') THEN
    v_new_piso := 'N/A';
    v_new_pos := v_new_estante;
    v_pkg_piso := NULL;
  ELSE
    v_new_pos := v_new_estante || '-' || v_new_piso;
    v_pkg_piso := v_new_piso;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.estanterias_posiciones
    WHERE id <> p_posicion_id
      AND eliminado_en IS NULL
      AND UPPER(codigo_posicion) = v_new_pos
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Ya existe otra ubicación activa con el código ' || v_new_pos);
  END IF;

  UPDATE public.estanterias_posiciones
  SET
    codigo_estante = v_new_estante,
    nivel_piso = v_new_piso,
    codigo_posicion = v_new_pos,
    zona_tipo = UPPER(TRIM(COALESCE(NULLIF(p_nueva_zona_tipo, ''), 'ALMACENAJE'))),
    capacidad_max_paquetes = COALESCE(p_capacidad_max, 40),
    peso_max_kg = COALESCE(p_peso_max, 150),
    descripcion = NULLIF(TRIM(COALESCE(p_descripcion, '')), ''),
    actualizado_en = v_now
  WHERE id = p_posicion_id;

  IF UPPER(v_cur.codigo_posicion) <> v_new_pos THEN
    FOR v_pkg IN
      SELECT id, numero_recibo_bodega, nombre_consignatario, ubicacion_actual, posicion_estante
      FROM public.paquetes
      WHERE eliminado_en IS NULL
        AND estado_amex <> 'entregado'
        AND ubicacion_actual <> 'Entregado'
        AND (
          UPPER(COALESCE(posicion_estante, '')) = UPPER(v_cur.codigo_posicion)
          OR (
            UPPER(COALESCE(anaquel, '')) = UPPER(v_cur.codigo_estante)
            AND UPPER(COALESCE(piso, 'N/A')) = UPPER(COALESCE(v_cur.nivel_piso, 'N/A'))
          )
        )
    LOOP
      UPDATE public.paquetes
      SET
        anaquel = v_new_estante,
        piso = v_pkg_piso,
        posicion_estante = v_new_pos,
        actualizado_en = v_now
      WHERE id = v_pkg.id;

      INSERT INTO public.movimientos_kardex (
        paquete_id,
        codigo_paquete,
        consignatario,
        origen_descripcion,
        destino_descripcion,
        tipo_movimiento,
        motivo,
        usuario_operador,
        creado_en
      ) VALUES (
        v_pkg.id,
        v_pkg.numero_recibo_bodega,
        v_pkg.nombre_consignatario,
        COALESCE(v_pkg.ubicacion_actual, 'AmexLince') || ' (' || COALESCE(v_pkg.posicion_estante, v_cur.codigo_posicion) || ')',
        COALESCE(v_pkg.ubicacion_actual, 'AmexLince') || ' (' || v_new_pos || ')',
        'REUBICACION',
        'Renombrado de ubicación WMS desde Configuración: ' || v_cur.codigo_posicion || ' → ' || v_new_pos,
        COALESCE(NULLIF(TRIM(p_operador), ''), 'Administrador WMS'),
        v_now
      );

      v_updated_pkgs := v_updated_pkgs + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'codigo_anterior', v_cur.codigo_posicion,
    'codigo_nuevo', v_new_pos,
    'paquetes_actualizados', v_updated_pkgs
  );
END;
$$;

-- 8. Permisos seguros (Sprint 0 compatible)
REVOKE EXECUTE ON FUNCTION public.resolver_ubicacion_wms_catalogo(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_normalizar_ubicacion_paquete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_normalizar_escaneos_log_ubicacion() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.asignar_ubicacion_paquete(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_ubicacion_paquete(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.buscar_paquetes_servidor(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_paquetes_servidor(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.renombrar_ubicacion_wms(UUID, TEXT, TEXT, TEXT, INT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renombrar_ubicacion_wms(UUID, TEXT, TEXT, TEXT, INT, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'estanterias_posiciones'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.estanterias_posiciones;
  END IF;
END $$;
