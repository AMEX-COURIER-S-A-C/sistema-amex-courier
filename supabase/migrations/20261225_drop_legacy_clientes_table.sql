-- ============================================================================
-- MIGRACIÓN: ELIMINACIÓN DE TABLA LEGACY public.clientes
-- ============================================================================
-- Reemplazada completamente por public.amex_consignatarios_tib (3,559+ registros
-- TIB con índices GIN pg_trgm). Previo a esta migración se verificó:
--   - paquetes.cliente_id IS NOT NULL = 0
--   - cobros_vouchers.cliente_id IS NOT NULL = 0
--   - entregas_ordenes.cliente_id IS NOT NULL = 0
--   - 0 funciones/triggers en public referenciando public.clientes
--   - Todos los módulos del ERP (Directorio, Formato de Entrega, Invoices USA,
--     Procesador DNI, Cobros, Dashboard) conectados a amex_consignatarios_tib.
-- ============================================================================

ALTER TABLE public.paquetes
  DROP CONSTRAINT IF EXISTS paquetes_cliente_id_fkey;

ALTER TABLE public.cobros_vouchers
  DROP CONSTRAINT IF EXISTS cobros_vouchers_cliente_id_fkey;

ALTER TABLE public.entregas_ordenes
  DROP CONSTRAINT IF EXISTS entregas_ordenes_cliente_id_fkey;

DROP TABLE IF EXISTS public.clientes;
