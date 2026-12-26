-- ============================================================================
-- MIGRACIÓN: CATÁLOGO DE CONSIGNATARIOS TIB EN ERP (Módulo 05 Directorio)
-- ============================================================================
-- Crea la tabla local public.amex_consignatarios_tib dentro del Supabase del ERP
-- replicando la arquitectura de alto rendimiento de amex_portal_clientes:
--   - Índices GIN (pg_trgm) para búsqueda instantánea por nombre o ID TIB
--   - Índice B-tree por volumen (total_paquetes DESC, nombre ASC)
--   - RLS estricto: lectura para autenticados, escritura exclusiva de service_role
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS public.amex_consignatarios_tib (
  id BIGSERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  iclient TEXT,
  total_paquetes INTEGER NOT NULL DEFAULT 0 CHECK (total_paquetes >= 0),
  recibidos INTEGER NOT NULL DEFAULT 0 CHECK (recibidos >= 0),
  enviados INTEGER NOT NULL DEFAULT 0 CHECK (enviados >= 0),
  entregados INTEGER NOT NULL DEFAULT 0 CHECK (entregados >= 0),
  ultimo_wr TEXT,
  ultima_fecha TEXT,
  fuente TEXT NOT NULL DEFAULT 'portal_mirror',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_amex_consignatarios_tib_nombre_trgm
  ON public.amex_consignatarios_tib USING gin (nombre gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_amex_consignatarios_tib_iclient_trgm
  ON public.amex_consignatarios_tib USING gin (iclient gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_amex_consignatarios_tib_total_desc
  ON public.amex_consignatarios_tib (total_paquetes DESC, nombre ASC);

ALTER TABLE public.amex_consignatarios_tib ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "amex_consignatarios_tib_select_auth" ON public.amex_consignatarios_tib;
CREATE POLICY "amex_consignatarios_tib_select_auth"
  ON public.amex_consignatarios_tib
  FOR SELECT
  TO authenticated
  USING (true);
