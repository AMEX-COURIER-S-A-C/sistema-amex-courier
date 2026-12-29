-- Migración: Mejoras Módulo 16 (Cuadre de cobros del chofer, moneda PEN por defecto y reversión automática de estado)
-- Fecha: 2026-12-28

ALTER TABLE public.despacho_paradas
  ADD COLUMN IF NOT EXISTS metodo_cobro TEXT,
  ADD COLUMN IF NOT EXISTS cobrado_en TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'despacho_paradas_metodo_cobro_check'
      AND conrelid = 'public.despacho_paradas'::regclass
  ) THEN
    ALTER TABLE public.despacho_paradas
      ADD CONSTRAINT despacho_paradas_metodo_cobro_check
      CHECK (
        metodo_cobro IS NULL
        OR metodo_cobro IN ('EFECTIVO', 'YAPE_PLIN', 'TRANSFERENCIA', 'YA_PAGADO_OFICINA')
      );
  END IF;
END $$;

ALTER TABLE public.despacho_paradas
  ALTER COLUMN moneda_cobro SET DEFAULT 'PEN';

CREATE INDEX IF NOT EXISTS idx_despacho_paradas_problema
  ON public.despacho_paradas (estado, creado_en DESC)
  WHERE estado IN ('NO_ENTREGADO', 'REPROGRAMADO');

CREATE OR REPLACE FUNCTION public.actualizar_contadores_ruta()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ruta_id UUID;
    v_total INTEGER;
    v_entregadas INTEGER;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_ruta_id := OLD.ruta_id;
    ELSE
        v_ruta_id := NEW.ruta_id;
    END IF;

    SELECT COUNT(*), COUNT(*) FILTER (WHERE estado = 'ENTREGADO')
    INTO v_total, v_entregadas
    FROM public.despacho_paradas
    WHERE ruta_id = v_ruta_id;

    UPDATE public.despachos_rutas
    SET total_paradas = v_total,
        paradas_entregadas = v_entregadas,
        actualizado_en = now(),
        estado = CASE
            WHEN estado = 'CANCELADO' THEN 'CANCELADO'
            WHEN v_total > 0 AND v_total = v_entregadas THEN 'COMPLETADO'
            WHEN estado = 'COMPLETADO' AND (v_total = 0 OR v_entregadas < v_total) THEN 'EN_RUTA'
            ELSE estado
        END
    WHERE id = v_ruta_id;

    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.actualizar_contadores_ruta() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.actualizar_contadores_ruta() FROM anon;
REVOKE EXECUTE ON FUNCTION public.actualizar_contadores_ruta() FROM authenticated;
