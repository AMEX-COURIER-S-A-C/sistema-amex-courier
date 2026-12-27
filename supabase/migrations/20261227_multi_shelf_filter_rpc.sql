-- Permitir seleccionar una o varias ubicaciones en p_shelf_filter (separadas por coma, ej: 'A1,DSP-Z2')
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
  v_search_clean TEXT := TRIM(COALESCE(p_search, ''));
  v_shelf_raw TEXT := TRIM(COALESCE(p_shelf_filter, 'ALL'));
  v_shelf_filters TEXT[] := NULL;
BEGIN
  IF v_shelf_raw <> '' AND UPPER(v_shelf_raw) <> 'ALL' THEN
    SELECT array_agg(DISTINCT TRIM(token))
    INTO v_shelf_filters
    FROM unnest(string_to_array(v_shelf_raw, ',')) AS token
    WHERE TRIM(token) <> '' AND UPPER(TRIM(token)) <> 'ALL';

    IF v_shelf_filters IS NOT NULL AND array_length(v_shelf_filters, 1) IS NULL THEN
      v_shelf_filters := NULL;
    END IF;
  END IF;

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
      OR (p_tipo_entrega IN ('Motorizado o Carro', 'Motorizado') AND p.tipo_entrega IN ('Motorizado o Carro', 'Motorizado'))
      OR p.tipo_entrega = p_tipo_entrega
    )
    AND (
      v_shelf_filters IS NULL
      OR EXISTS (
        SELECT 1
        FROM unnest(v_shelf_filters) AS sf
        WHERE
          (sf = 'OFI' AND (p.posicion_estante LIKE 'OFI%' OR p.anaquel = 'OFI'))
          OR (sf = 'REC' AND (p.posicion_estante LIKE 'REC%' OR (p.posicion_estante IS NULL AND p.anaquel IS NULL)))
          OR (sf = 'DSP' AND (p.posicion_estante LIKE 'DSP%' OR p.anaquel = 'DSP'))
          OR (
            sf NOT IN ('OFI', 'REC', 'DSP')
            AND (
              p.anaquel = sf
              OR p.posicion_estante = sf
              OR p.posicion_estante LIKE sf || '-%'
            )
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
        OR (p_tipo_entrega IN ('Motorizado o Carro', 'Motorizado') AND p.tipo_entrega IN ('Motorizado o Carro', 'Motorizado'))
        OR p.tipo_entrega = p_tipo_entrega
      )
      AND (
        v_shelf_filters IS NULL
        OR EXISTS (
          SELECT 1
          FROM unnest(v_shelf_filters) AS sf
          WHERE
            (sf = 'OFI' AND (p.posicion_estante LIKE 'OFI%' OR p.anaquel = 'OFI'))
            OR (sf = 'REC' AND (p.posicion_estante LIKE 'REC%' OR (p.posicion_estante IS NULL AND p.anaquel IS NULL)))
            OR (sf = 'DSP' AND (p.posicion_estante LIKE 'DSP%' OR p.anaquel = 'DSP'))
            OR (
              sf NOT IN ('OFI', 'REC', 'DSP')
              AND (
                p.anaquel = sf
                OR p.posicion_estante = sf
                OR p.posicion_estante LIKE sf || '-%'
              )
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
