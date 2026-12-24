-- Hotfix: PostgreSQL does not provide min(uuid).
-- Both statement-level triggers on public.hojas_cotejo_items failed on every INSERT/DELETE
-- since 2026-12-24 00:32:07 UTC, rolling back all writes to hojas_cotejo_items.
-- Cast hoja_id to text before aggregating and back to uuid.

CREATE OR REPLACE FUNCTION private_audit.capture_bulk_cotejo_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_cnt integer;
  v_hoja_id uuid;
  v_sample text[];
  v_actor record;
BEGIN
  SELECT count(*), min(hoja_id::text)::uuid INTO v_cnt, v_hoja_id FROM new_rows;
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
$function$;

CREATE OR REPLACE FUNCTION private_audit.capture_bulk_cotejo_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_cnt integer;
  v_hoja_id uuid;
  v_sample text[];
  v_actor record;
  v_sev text := 'MEDIA';
BEGIN
  SELECT count(*), min(hoja_id::text)::uuid INTO v_cnt, v_hoja_id FROM old_rows;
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
$function$;
