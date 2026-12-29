-- Sprint 5: Supabase performance optimizations
-- 1. Fix auth_rls_initplan on 5 borrador/queue tables by wrapping auth.jwt() in (SELECT auth.jwt())
-- 2. Consolidate multiple permissive SELECT policies on public.inventario_tib_diario
-- 3. Add covering indexes for 4 unindexed foreign keys
-- 4. Drop 4 confirmed duplicate indexes

-- 1. RLS initplan optimization
DROP POLICY IF EXISTS actas_entrega_borradores_authenticated_owner ON public.actas_entrega_borradores;
CREATE POLICY actas_entrega_borradores_authenticated_owner
  ON public.actas_entrega_borradores
  FOR ALL
  TO authenticated
  USING (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)))
  WITH CHECK (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)));

DROP POLICY IF EXISTS dni_matrix_borradores_authenticated_owner ON public.dni_matrix_borradores;
CREATE POLICY dni_matrix_borradores_authenticated_owner
  ON public.dni_matrix_borradores
  FOR ALL
  TO authenticated
  USING (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)))
  WITH CHECK (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)));

DROP POLICY IF EXISTS invoices_borradores_authenticated_owner ON public.invoices_borradores;
CREATE POLICY invoices_borradores_authenticated_owner
  ON public.invoices_borradores
  FOR ALL
  TO authenticated
  USING (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)))
  WITH CHECK (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)));

DROP POLICY IF EXISTS rotulos_borradores_authenticated_owner ON public.rotulos_borradores;
CREATE POLICY rotulos_borradores_authenticated_owner
  ON public.rotulos_borradores
  FOR ALL
  TO authenticated
  USING (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)))
  WITH CHECK (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)));

DROP POLICY IF EXISTS scanner_staging_queue_authenticated_owner ON public.scanner_staging_queue;
CREATE POLICY scanner_staging_queue_authenticated_owner
  ON public.scanner_staging_queue
  FOR ALL
  TO authenticated
  USING (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)))
  WITH CHECK (lower(usuario_email) = lower(COALESCE((SELECT auth.jwt()) ->> 'email'::text, ''::text)));

-- 2. Split inventario_tib_diario ALL policy so SELECT is covered by a single policy
DROP POLICY IF EXISTS inventario_tib_diario_insert_update ON public.inventario_tib_diario;
DROP POLICY IF EXISTS inventario_tib_diario_insert ON public.inventario_tib_diario;
DROP POLICY IF EXISTS inventario_tib_diario_update ON public.inventario_tib_diario;
DROP POLICY IF EXISTS inventario_tib_diario_delete ON public.inventario_tib_diario;

CREATE POLICY inventario_tib_diario_insert
  ON public.inventario_tib_diario
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY inventario_tib_diario_update
  ON public.inventario_tib_diario
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY inventario_tib_diario_delete
  ON public.inventario_tib_diario
  FOR DELETE
  TO authenticated
  USING (true);

-- 3. Add covering indexes for unindexed foreign keys
CREATE INDEX IF NOT EXISTS escaneos_log_usuario_id_idx
  ON public.escaneos_log (usuario_id);

CREATE INDEX IF NOT EXISTS manifiestos_tib_detalles_manifiesto_id_idx
  ON public.manifiestos_tib_detalles (manifiesto_id);

CREATE INDEX IF NOT EXISTS movimientos_kardex_usuario_id_idx
  ON public.movimientos_kardex (usuario_id);

CREATE INDEX IF NOT EXISTS paquetes_creado_por_idx
  ON public.paquetes (creado_por);

-- 4. Drop 4 confirmed duplicate indexes
DROP INDEX IF EXISTS public.idx_paquetes_wr;
DROP INDEX IF EXISTS public.idx_boletas_shalom_fecha;
DROP INDEX IF EXISTS public.idx_boletas_shalom_destino;
DROP INDEX IF EXISTS public.idx_auditoria_creado_en_desc;
