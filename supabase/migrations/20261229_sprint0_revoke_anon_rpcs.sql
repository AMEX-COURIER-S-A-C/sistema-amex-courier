-- Sprint 0: Contención inmediata de seguridad en RPCs y funciones de trigger
-- Fecha: 2026-12-29
-- 1) Revocar EXECUTE a PUBLIC/anon en funciones SECURITY DEFINER expuestas via PostgREST.
-- 2) Revocar EXECUTE a PUBLIC/anon/authenticated en funciones de trigger e internas.
-- 3) Fijar search_path explícito para eliminar advertencias function_search_path_mutable.

-- RPCs operativas: solo usuarios autenticados y service_role
REVOKE EXECUTE ON FUNCTION public.buscar_paquetes_servidor(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_paquetes_servidor(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT, TEXT
) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.asignar_ubicacion_paquete(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_ubicacion_paquete(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT
) TO authenticated, service_role;

-- Funciones de trigger e internas: nunca invocables por anon/authenticated vía RPC
REVOKE EXECUTE ON FUNCTION public.trg_normalizar_escaneos_log_ubicacion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_normalizar_ubicacion_paquete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.normalize_wr_paquetes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._cleanup_dead_cols_internal() FROM PUBLIC, anon, authenticated;

-- Fijar search_path seguro en todas las funciones señaladas por Supabase Security Advisor
ALTER FUNCTION public.buscar_paquetes_servidor(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT, TEXT
) SET search_path = public, pg_temp;

ALTER FUNCTION public.asignar_ubicacion_paquete(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT
) SET search_path = public, pg_temp;

ALTER FUNCTION public.trg_normalizar_escaneos_log_ubicacion() SET search_path = public, pg_temp;
ALTER FUNCTION public.trg_normalizar_ubicacion_paquete() SET search_path = public, pg_temp;
ALTER FUNCTION public.normalize_wr_paquetes() SET search_path = public, pg_temp;
ALTER FUNCTION public._cleanup_dead_cols_internal() SET search_path = public, pg_temp;
