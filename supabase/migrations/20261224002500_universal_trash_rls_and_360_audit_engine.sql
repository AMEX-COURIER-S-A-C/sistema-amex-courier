-- ============================================================================
-- FASE 1: GOBERNANZA 360°, PAPELERA UNIVERSAL, SNAPSHOTS EXCEL & TRIGGERS SQL
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private_audit;
REVOKE ALL ON SCHEMA private_audit FROM PUBLIC, anon, authenticated;

-- 1. Estandarizar columnas de Papelera (Soft Delete) en todos los módulos operativos
ALTER TABLE public.paquetes
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text;

ALTER TABLE public.cobros_vouchers
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text;

ALTER TABLE public.boletas_shalom
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text;

ALTER TABLE public.manifiestos_tib
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.despachos_rutas
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.invoices_historial
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.actas_entrega_historial
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.rotulos_historial
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.estanterias_posiciones
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS eliminado_en timestamptz,
  ADD COLUMN IF NOT EXISTS eliminado_por uuid,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre text,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion text;

CREATE INDEX IF NOT EXISTS idx_manifiestos_tib_activos ON public.manifiestos_tib (creado_en DESC) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_manifiestos_tib_papelera ON public.manifiestos_tib (eliminado_en DESC) WHERE eliminado_en IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_despachos_rutas_activos ON public.despachos_rutas (creado_en DESC) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_despachos_rutas_papelera ON public.despachos_rutas (eliminado_en DESC) WHERE eliminado_en IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_historial_activos ON public.invoices_historial (creado_en DESC) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_historial_papelera ON public.invoices_historial (eliminado_en DESC) WHERE eliminado_en IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_actas_entrega_activos ON public.actas_entrega_historial (creado_en DESC) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_actas_entrega_papelera ON public.actas_entrega_historial (eliminado_en DESC) WHERE eliminado_en IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rotulos_historial_activos ON public.rotulos_historial (creado_en DESC) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_rotulos_historial_papelera ON public.rotulos_historial (eliminado_en DESC) WHERE eliminado_en IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_estanterias_activas ON public.estanterias_posiciones (codigo_posicion) WHERE eliminado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_clientes_activos ON public.clientes (creado_en DESC) WHERE eliminado_en IS NULL;

-- 2. Función segura de verificación de Administrador (NUNCA confía en user_metadata)
CREATE OR REPLACE FUNCTION public.es_admin_sistema()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt jsonb;
  v_jwt_role text;
  v_email text;
  v_app_rol text;
  v_uid uuid;
  v_db_rol text;
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  v_jwt := coalesce(auth.jwt(), '{}'::jsonb);
  v_jwt_role := lower(coalesce(v_jwt ->> 'role', ''));
  IF v_jwt_role = 'service_role' THEN
    RETURN true;
  END IF;

  v_email := lower(trim(coalesce(v_jwt ->> 'email', '')));
  IF v_email = 'sistemaamexcourier@gmail.com' THEN
    RETURN true;
  END IF;

  v_app_rol := lower(trim(coalesce(v_jwt -> 'app_metadata' ->> 'rol', '')));
  IF v_app_rol IN ('admin', 'administrador', 'gerente general', 'gerente_general', 'super_admin') THEN
    RETURN true;
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  SELECT lower(trim(r.nombre))
    INTO v_db_rol
    FROM public.perfiles_usuarios pu
    JOIN public.roles_sistema r ON r.id = pu.rol_id
   WHERE pu.id = v_uid
     AND coalesce(pu.activo, true) = true
   LIMIT 1;

  RETURN coalesce(v_db_rol, '') IN ('admin', 'administrador', 'gerente general', 'gerente_general', 'super_admin');
END;
$$;

REVOKE ALL ON FUNCTION public.es_admin_sistema() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_admin_sistema() TO authenticated, service_role;

-- 3. Tabla de Snapshots Recuperables de Lotes de Filas (AMEX Excel / limpiezas masivas)
CREATE TABLE IF NOT EXISTS public.papelera_lotes_datos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modulo text NOT NULL DEFAULT 'AMEX_EXCEL',
  tabla_origen text NOT NULL DEFAULT 'hojas_cotejo_items',
  contenedor_id uuid,
  contenedor_titulo text,
  cantidad_filas integer NOT NULL DEFAULT 0,
  muestra_codigos text[] NOT NULL DEFAULT '{}'::text[],
  filas_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  eliminado_por uuid,
  eliminado_por_nombre text,
  usuario_email text,
  motivo text,
  restaurado_en timestamptz,
  restaurado_por uuid,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_papelera_lotes_pendientes
  ON public.papelera_lotes_datos (creado_en DESC)
  WHERE restaurado_en IS NULL;

CREATE INDEX IF NOT EXISTS idx_papelera_lotes_contenedor
  ON public.papelera_lotes_datos (contenedor_id, creado_en DESC);

ALTER TABLE public.papelera_lotes_datos ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.papelera_lotes_datos TO authenticated, service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'papelera_lotes_datos' AND policyname = 'papelera_lotes_select_auth') THEN
    CREATE POLICY papelera_lotes_select_auth ON public.papelera_lotes_datos FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'papelera_lotes_datos' AND policyname = 'papelera_lotes_insert_auth') THEN
    CREATE POLICY papelera_lotes_insert_auth ON public.papelera_lotes_datos FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'papelera_lotes_datos' AND policyname = 'papelera_lotes_update_auth') THEN
    CREATE POLICY papelera_lotes_update_auth ON public.papelera_lotes_datos FOR UPDATE TO authenticated USING ((select auth.uid()) IS NOT NULL) WITH CHECK ((select auth.uid()) IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'papelera_lotes_datos' AND policyname = 'papelera_lotes_delete_admin') THEN
    CREATE POLICY papelera_lotes_delete_admin ON public.papelera_lotes_datos FOR DELETE TO authenticated USING ((select public.es_admin_sistema()));
  END IF;
END;
$$;

-- 4. Tabla Compacta de Productividad y Tiempo Activo Diario por Usuario (~1.4 MB/año)
CREATE TABLE IF NOT EXISTS public.productividad_usuarios_diaria (
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  usuario_id uuid NOT NULL,
  usuario_nombre text NOT NULL,
  usuario_email text NOT NULL,
  segundos_activos integer NOT NULL DEFAULT 0,
  sesiones_count integer NOT NULL DEFAULT 0,
  acciones_totales integer NOT NULL DEFAULT 0,
  creaciones_count integer NOT NULL DEFAULT 0,
  ediciones_count integer NOT NULL DEFAULT 0,
  eliminaciones_count integer NOT NULL DEFAULT 0,
  busquedas_count integer NOT NULL DEFAULT 0,
  exportaciones_count integer NOT NULL DEFAULT 0,
  impresiones_count integer NOT NULL DEFAULT 0,
  escaneos_count integer NOT NULL DEFAULT 0,
  modulos_segundos jsonb NOT NULL DEFAULT '{}'::jsonb,
  ultimo_modulo text,
  ultima_ip text,
  ultimo_dispositivo text,
  ultima_actividad_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fecha, usuario_id)
);

CREATE INDEX IF NOT EXISTS idx_productividad_fecha_desc
  ON public.productividad_usuarios_diaria (fecha DESC, segundos_activos DESC);

ALTER TABLE public.productividad_usuarios_diaria ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.productividad_usuarios_diaria TO authenticated, service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'productividad_usuarios_diaria' AND policyname = 'productividad_select_own_or_admin') THEN
    CREATE POLICY productividad_select_own_or_admin ON public.productividad_usuarios_diaria FOR SELECT TO authenticated USING ((select auth.uid()) = usuario_id OR (select public.es_admin_sistema()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'productividad_usuarios_diaria' AND policyname = 'productividad_insert_own') THEN
    CREATE POLICY productividad_insert_own ON public.productividad_usuarios_diaria FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = usuario_id OR (select public.es_admin_sistema()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'productividad_usuarios_diaria' AND policyname = 'productividad_update_own') THEN
    CREATE POLICY productividad_update_own ON public.productividad_usuarios_diaria FOR UPDATE TO authenticated USING ((select auth.uid()) = usuario_id OR (select public.es_admin_sistema())) WITH CHECK ((select auth.uid()) = usuario_id OR (select public.es_admin_sistema()));
  END IF;
END;
$$;

-- 5. Evolución aditiva de auditoria_sistema + índices de alta velocidad
ALTER TABLE public.auditoria_sistema
  ADD COLUMN IF NOT EXISTS categoria text NOT NULL DEFAULT 'DATOS',
  ADD COLUMN IF NOT EXISTS severidad text NOT NULL DEFAULT 'INFO',
  ADD COLUMN IF NOT EXISTS tabla_afectada text,
  ADD COLUMN IF NOT EXISTS es_lote boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cantidad_afectada integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS duracion_ms integer,
  ADD COLUMN IF NOT EXISTS metadata jsonb;

CREATE INDEX IF NOT EXISTS idx_auditoria_creado_en_desc
  ON public.auditoria_sistema (creado_en DESC);

CREATE INDEX IF NOT EXISTS idx_auditoria_usuario_fecha
  ON public.auditoria_sistema (usuario_email, creado_en DESC);

CREATE INDEX IF NOT EXISTS idx_auditoria_modulo_fecha
  ON public.auditoria_sistema (modulo, creado_en DESC);

CREATE INDEX IF NOT EXISTS idx_auditoria_riesgo_activo
  ON public.auditoria_sistema (creado_en DESC)
  WHERE severidad IN ('ALTA', 'CRITICA');

-- 6. Guardián en Base de Datos contra Hard DELETE
CREATE OR REPLACE FUNCTION private_audit.guard_hard_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'despachos_rutas'
     AND OLD.eliminado_en IS NULL
     AND coalesce(OLD.total_paradas, 0) >= 0
     AND OLD.creado_en >= (now() - interval '10 seconds')
     AND NOT EXISTS (SELECT 1 FROM public.despacho_paradas dp WHERE dp.ruta_id = OLD.id) THEN
    RETURN OLD;
  END IF;

  IF OLD.eliminado_en IS NULL THEN
    RAISE EXCEPTION 'Operación bloqueada por Gobernanza AMEX: el registro de % debe moverse primero a la Papelera antes de eliminarse definitivamente.', TG_TABLE_NAME;
  END IF;

  IF NOT public.es_admin_sistema() THEN
    RAISE EXCEPTION 'Operación bloqueada por Gobernanza AMEX: solo un Administrador puede vaciar registros definitivamente de la Papelera.';
  END IF;

  RETURN OLD;
END;
$$;

-- 7. Trigger SQL Universal de Auditoría Delta
CREATE OR REPLACE FUNCTION private_audit.resolve_actor_info(p_row jsonb)
RETURNS TABLE(actor_id uuid, actor_name text, actor_email text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt jsonb;
  v_uid uuid;
  v_email text;
  v_name text;
  v_ctx_id text;
BEGIN
  v_ctx_id := nullif(current_setting('app.actor_id', true), '');
  IF v_ctx_id IS NOT NULL THEN
    BEGIN
      v_uid := v_ctx_id::uuid;
    EXCEPTION WHEN OTHERS THEN
      v_uid := NULL;
    END;
  END IF;

  IF v_uid IS NULL THEN
    v_uid := auth.uid();
  END IF;

  v_jwt := coalesce(auth.jwt(), '{}'::jsonb);
  v_email := coalesce(
    nullif(current_setting('app.actor_email', true), ''),
    nullif(v_jwt ->> 'email', ''),
    nullif(p_row ->> 'operador_email', ''),
    nullif(p_row ->> 'usuario_email', '')
  );

  v_name := coalesce(
    nullif(current_setting('app.actor_name', true), ''),
    nullif(v_jwt -> 'user_metadata' ->> 'nombre_completo', ''),
    nullif(v_jwt -> 'user_metadata' ->> 'nombre', '')
  );

  IF (v_name IS NULL OR v_email IS NULL) AND v_uid IS NOT NULL THEN
    SELECT coalesce(v_name, pu.nombre_completo),
           coalesce(v_email, pu.email)
      INTO v_name, v_email
      FROM public.perfiles_usuarios pu
     WHERE pu.id = v_uid
     LIMIT 1;
  END IF;

  v_name := coalesce(
    v_name,
    nullif(p_row ->> 'eliminado_por_nombre', ''),
    nullif(p_row ->> 'operador_nombre', ''),
    nullif(p_row ->> 'creado_por', ''),
    nullif(p_row ->> 'registrado_por', ''),
    'Operador AMEX'
  );

  v_email := coalesce(v_email, 'sistema@amexcourier.online');

  RETURN QUERY SELECT v_uid, v_name, v_email;
END;
$$;

CREATE OR REPLACE FUNCTION private_audit.capture_table_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_modulo text;
  v_accion text;
  v_categoria text := 'DATOS';
  v_severidad text := 'INFO';
  v_old_json jsonb;
  v_new_json jsonb;
  v_diff_old jsonb := '{}'::jsonb;
  v_diff_new jsonb := '{}'::jsonb;
  v_key text;
  v_reg_id text;
  v_label text;
  v_detalles text;
  v_actor record;
  v_recent_deletes integer := 0;
  v_ignored_keys constant text[] := ARRAY[
    'actualizado_en', 'invoice_data', 'slot_snapshot', 'filas_snapshot', 'paquetes'
  ];
BEGIN
  IF current_setting('app.skip_audit_trigger', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_modulo := CASE TG_TABLE_NAME
    WHEN 'paquetes' THEN 'INVENTARIO'
    WHEN 'estanterias_posiciones' THEN 'INVENTARIO'
    WHEN 'hojas_cotejo' THEN 'AMEX_EXCEL'
    WHEN 'cobros_vouchers' THEN 'COBROS'
    WHEN 'clientes' THEN 'CLIENTES'
    WHEN 'rotulos_historial' THEN 'ROTULOS'
    WHEN 'boletas_shalom' THEN 'BOLETAS_SHALOM'
    WHEN 'actas_entrega_historial' THEN 'FORMATO_ENTREGA'
    WHEN 'invoices_historial' THEN 'INVOICES_USA'
    WHEN 'perfiles_usuarios' THEN 'USUARIOS'
    WHEN 'roles_sistema' THEN 'USUARIOS'
    WHEN 'despachos_rutas' THEN 'DESPACHO_RUTAS'
    WHEN 'manifiestos_tib' THEN 'MANIFIESTOS_TIB'
    ELSE upper(TG_TABLE_NAME)
  END;

  IF TG_TABLE_NAME IN ('perfiles_usuarios', 'roles_sistema') THEN
    v_categoria := 'SEGURIDAD';
    v_severidad := 'ALTA';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_new_json := to_jsonb(NEW) - v_ignored_keys;
    SELECT * INTO v_actor FROM private_audit.resolve_actor_info(to_jsonb(NEW));
    v_reg_id := coalesce(NEW.id::text, '');
    v_accion := 'CREAR';
    v_label := coalesce(
      to_jsonb(NEW) ->> 'numero_recibo_bodega',
      to_jsonb(NEW) ->> 'titulo',
      to_jsonb(NEW) ->> 'codigo_cobro',
      to_jsonb(NEW) ->> 'invoice_number',
      to_jsonb(NEW) ->> 'codigo_acta',
      to_jsonb(NEW) ->> 'codigo_ruta',
      to_jsonb(NEW) ->> 'archivo_nombre',
      to_jsonb(NEW) ->> 'destinatario_nombre',
      to_jsonb(NEW) ->> 'nombre_completo',
      to_jsonb(NEW) ->> 'nombre',
      v_reg_id
    );
    v_detalles := format('Creado en %s: %s', v_modulo, v_label);
    v_diff_old := NULL;
    v_diff_new := v_new_json;

  ELSIF TG_OP = 'UPDATE' THEN
    v_old_json := to_jsonb(OLD);
    v_new_json := to_jsonb(NEW);
    SELECT * INTO v_actor FROM private_audit.resolve_actor_info(v_new_json);
    v_reg_id := coalesce(NEW.id::text, '');

    FOR v_key IN SELECT jsonb_object_keys(v_new_json)
    LOOP
      IF NOT (v_key = ANY(v_ignored_keys)) AND (v_old_json -> v_key) IS DISTINCT FROM (v_new_json -> v_key) THEN
        v_diff_old := v_diff_old || jsonb_build_object(v_key, v_old_json -> v_key);
        v_diff_new := v_diff_new || jsonb_build_object(v_key, v_new_json -> v_key);
      END IF;
    END LOOP;

    IF v_diff_new = '{}'::jsonb THEN
      RETURN NEW;
    END IF;

    v_label := coalesce(
      v_new_json ->> 'numero_recibo_bodega',
      v_new_json ->> 'titulo',
      v_new_json ->> 'codigo_cobro',
      v_new_json ->> 'invoice_number',
      v_new_json ->> 'codigo_acta',
      v_new_json ->> 'codigo_ruta',
      v_new_json ->> 'archivo_nombre',
      v_new_json ->> 'destinatario_nombre',
      v_new_json ->> 'nombre_completo',
      v_new_json ->> 'nombre',
      v_reg_id
    );

    IF (v_old_json ->> 'eliminado_en') IS NULL AND (v_new_json ->> 'eliminado_en') IS NOT NULL THEN
      v_accion := 'ELIMINAR_SOFT';
      v_severidad := CASE WHEN v_severidad = 'ALTA' THEN 'ALTA' ELSE 'MEDIA' END;
      v_detalles := format('Enviado a Papelera en %s: %s', v_modulo, v_label);

      SELECT count(*)
        INTO v_recent_deletes
        FROM public.auditoria_sistema a
       WHERE a.usuario_email = v_actor.actor_email
         AND a.accion IN ('ELIMINAR_SOFT', 'ELIMINAR_DEFINITIVO', 'LIMPIAR_FILAS')
         AND a.creado_en >= (now() - interval '3 minutes');

      IF v_recent_deletes >= 5 THEN
        v_severidad := 'CRITICA';
        v_detalles := format('ALERTA BORRADO MASIVO (%s en 3 min) en %s: %s', v_recent_deletes + 1, v_modulo, v_label);
      END IF;

    ELSIF (v_old_json ->> 'eliminado_en') IS NOT NULL AND (v_new_json ->> 'eliminado_en') IS NULL THEN
      v_accion := 'RESTAURAR';
      v_detalles := format('Restaurado desde Papelera en %s: %s', v_modulo, v_label);
    ELSE
      v_accion := 'EDITAR';
      v_detalles := format('Actualizado en %s: %s', v_modulo, v_label);
    END IF;

  ELSIF TG_OP = 'DELETE' THEN
    v_old_json := to_jsonb(OLD) - v_ignored_keys;
    SELECT * INTO v_actor FROM private_audit.resolve_actor_info(to_jsonb(OLD));
    v_reg_id := coalesce(OLD.id::text, '');
    v_accion := 'ELIMINAR_DEFINITIVO';
    v_severidad := 'ALTA';
    v_label := coalesce(
      v_old_json ->> 'numero_recibo_bodega',
      v_old_json ->> 'titulo',
      v_old_json ->> 'codigo_cobro',
      v_old_json ->> 'invoice_number',
      v_old_json ->> 'codigo_acta',
      v_old_json ->> 'codigo_ruta',
      v_old_json ->> 'archivo_nombre',
      v_old_json ->> 'destinatario_nombre',
      v_old_json ->> 'nombre_completo',
      v_old_json ->> 'nombre',
      v_reg_id
    );
    v_detalles := format('Eliminado DEFINITIVAMENTE de Papelera en %s: %s', v_modulo, v_label);
    v_diff_old := v_old_json;
    v_diff_new := NULL;
  END IF;

  INSERT INTO public.auditoria_sistema (
    usuario_id,
    usuario_nombre,
    usuario_email,
    modulo,
    accion,
    categoria,
    severidad,
    tabla_afectada,
    registro_id,
    detalles,
    valores_anteriores,
    valores_nuevos,
    es_lote,
    cantidad_afectada
  ) VALUES (
    v_actor.actor_id,
    v_actor.actor_name,
    v_actor.actor_email,
    v_modulo,
    v_accion,
    v_categoria,
    v_severidad,
    TG_TABLE_NAME,
    v_reg_id,
    v_detalles,
    v_diff_old,
    v_diff_new,
    false,
    1
  );

  IF v_actor.actor_id IS NOT NULL THEN
    INSERT INTO public.productividad_usuarios_diaria (
      fecha,
      usuario_id,
      usuario_nombre,
      usuario_email,
      acciones_totales,
      creaciones_count,
      ediciones_count,
      eliminaciones_count,
      ultimo_modulo,
      ultima_actividad_en
    ) VALUES (
      CURRENT_DATE,
      v_actor.actor_id,
      v_actor.actor_name,
      v_actor.actor_email,
      1,
      CASE WHEN v_accion = 'CREAR' THEN 1 ELSE 0 END,
      CASE WHEN v_accion IN ('EDITAR', 'RESTAURAR') THEN 1 ELSE 0 END,
      CASE WHEN v_accion IN ('ELIMINAR_SOFT', 'ELIMINAR_DEFINITIVO') THEN 1 ELSE 0 END,
      v_modulo,
      now()
    )
    ON CONFLICT (fecha, usuario_id) DO UPDATE SET
      acciones_totales = public.productividad_usuarios_diaria.acciones_totales + 1,
      creaciones_count = public.productividad_usuarios_diaria.creaciones_count + (CASE WHEN v_accion = 'CREAR' THEN 1 ELSE 0 END),
      ediciones_count = public.productividad_usuarios_diaria.ediciones_count + (CASE WHEN v_accion IN ('EDITAR', 'RESTAURAR') THEN 1 ELSE 0 END),
      eliminaciones_count = public.productividad_usuarios_diaria.eliminaciones_count + (CASE WHEN v_accion IN ('ELIMINAR_SOFT', 'ELIMINAR_DEFINITIVO') THEN 1 ELSE 0 END),
      ultimo_modulo = EXCLUDED.ultimo_modulo,
      ultima_actividad_en = now();
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION private_audit.capture_bulk_cotejo_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cnt integer;
  v_hoja_id uuid;
  v_sample text[];
  v_actor record;
BEGIN
  SELECT count(*), min(hoja_id) INTO v_cnt, v_hoja_id FROM new_rows;
  IF coalesce(v_cnt, 0) < 2 THEN
    RETURN NULL;
  END IF;

  SELECT array_agg(codigo_wr)
    INTO v_sample
    FROM (SELECT codigo_wr FROM new_rows WHERE coalesce(codigo_wr, '') <> '' LIMIT 8) s;

  SELECT * INTO v_actor FROM private_audit.resolve_actor_info('{}'::jsonb);

  INSERT INTO public.auditoria_sistema (
    usuario_id, usuario_nombre, usuario_email, modulo, accion, categoria, severidad,
    tabla_afectada, registro_id, detalles, valores_nuevos, es_lote, cantidad_afectada
  ) VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.actor_email,
    'AMEX_EXCEL', 'PEGAR_LOTE', 'DATOS', 'INFO',
    'hojas_cotejo_items', coalesce(v_hoja_id::text, ''),
    format('Insertadas %s filas en hoja AMEX Excel', v_cnt),
    jsonb_build_object('cantidad', v_cnt, 'muestra_wrs', coalesce(v_sample, '{}'::text[])),
    true, v_cnt
  );
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION private_audit.capture_bulk_cotejo_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cnt integer;
  v_hoja_id uuid;
  v_sample text[];
  v_actor record;
  v_sev text := 'MEDIA';
BEGIN
  SELECT count(*), min(hoja_id) INTO v_cnt, v_hoja_id FROM old_rows;
  IF coalesce(v_cnt, 0) = 0 THEN
    RETURN NULL;
  END IF;

  IF v_cnt >= 15 THEN
    v_sev := 'ALTA';
  END IF;

  SELECT array_agg(codigo_wr)
    INTO v_sample
    FROM (SELECT codigo_wr FROM old_rows WHERE coalesce(codigo_wr, '') <> '' LIMIT 10) s;

  SELECT * INTO v_actor FROM private_audit.resolve_actor_info('{}'::jsonb);

  INSERT INTO public.auditoria_sistema (
    usuario_id, usuario_nombre, usuario_email, modulo, accion, categoria, severidad,
    tabla_afectada, registro_id, detalles, valores_anteriores, es_lote, cantidad_afectada
  ) VALUES (
    v_actor.actor_id, v_actor.actor_name, v_actor.actor_email,
    'AMEX_EXCEL', 'LIMPIAR_FILAS', 'DATOS', v_sev,
    'hojas_cotejo_items', coalesce(v_hoja_id::text, ''),
    format('Eliminadas %s filas dentro de hoja AMEX Excel', v_cnt),
    jsonb_build_object('cantidad', v_cnt, 'muestra_wrs', coalesce(v_sample, '{}'::text[])),
    v_cnt > 1, v_cnt
  );
  RETURN NULL;
END;
$$;

-- 8. Conectar Guardián Hard-Delete y Triggers de Auditoría sin sentencias destructivas
DO $$
DECLARE
  t text;
  soft_delete_tables text[] := ARRAY[
    'paquetes',
    'hojas_cotejo',
    'cobros_vouchers',
    'boletas_shalom',
    'manifiestos_tib',
    'despachos_rutas',
    'invoices_historial',
    'actas_entrega_historial',
    'rotulos_historial',
    'estanterias_posiciones',
    'clientes'
  ];
  audited_tables text[] := ARRAY[
    'paquetes',
    'hojas_cotejo',
    'cobros_vouchers',
    'boletas_shalom',
    'manifiestos_tib',
    'despachos_rutas',
    'invoices_historial',
    'actas_entrega_historial',
    'rotulos_historial',
    'estanterias_posiciones',
    'clientes',
    'perfiles_usuarios',
    'roles_sistema'
  ];
BEGIN
  FOREACH t IN ARRAY soft_delete_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgname = 'trg_guard_hard_delete'
        AND tgrelid = format('public.%I', t)::regclass
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER trg_guard_hard_delete BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private_audit.guard_hard_delete();',
        t
      );
    END IF;
  END LOOP;

  FOREACH t IN ARRAY audited_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgname = 'trg_audit_360'
        AND tgrelid = format('public.%I', t)::regclass
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER trg_audit_360 AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private_audit.capture_table_change();',
        t
      );
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_audit_bulk_cotejo_ins'
      AND tgrelid = 'public.hojas_cotejo_items'::regclass
  ) THEN
    CREATE TRIGGER trg_audit_bulk_cotejo_ins
      AFTER INSERT ON public.hojas_cotejo_items
      REFERENCING NEW TABLE AS new_rows
      FOR EACH STATEMENT
      EXECUTE FUNCTION private_audit.capture_bulk_cotejo_insert();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_audit_bulk_cotejo_del'
      AND tgrelid = 'public.hojas_cotejo_items'::regclass
  ) THEN
    CREATE TRIGGER trg_audit_bulk_cotejo_del
      AFTER DELETE ON public.hojas_cotejo_items
      REFERENCING OLD TABLE AS old_rows
      FOR EACH STATEMENT
      EXECUTE FUNCTION private_audit.capture_bulk_cotejo_delete();
  END IF;
END;
$$;
