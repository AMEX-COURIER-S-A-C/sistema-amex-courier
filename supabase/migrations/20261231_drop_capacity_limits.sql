-- Migración: Eliminar límites máximos de capacidad de paquetes y peso por ubicación WMS
-- Las ubicaciones en AMEX Courier operan sin límite fijo de paquetes ni kilos.

-- 1. Reemplazar RPC `renombrar_ubicacion_wms` sin parámetros de capacidad/peso
DROP FUNCTION IF EXISTS public.renombrar_ubicacion_wms(UUID, TEXT, TEXT, TEXT, INT, NUMERIC, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.renombrar_ubicacion_wms(
  p_posicion_id UUID,
  p_nuevo_codigo_estante TEXT,
  p_nuevo_nivel_piso TEXT DEFAULT 'N/A',
  p_nueva_zona_tipo TEXT DEFAULT 'ALMACENAJE',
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

REVOKE ALL ON FUNCTION public.renombrar_ubicacion_wms(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renombrar_ubicacion_wms(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 2. Eliminar físicamente las columnas de límites máximos en estanterias_posiciones
ALTER TABLE public.estanterias_posiciones
  DROP COLUMN IF EXISTS capacidad_max_paquetes,
  DROP COLUMN IF EXISTS peso_max_kg;
