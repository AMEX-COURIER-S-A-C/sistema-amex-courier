-- Papelera (Soft Delete) para el Módulo 2: AMEX Excel (hojas_cotejo).
-- Permite mover hojas/libros y pestañas a la papelera sin borrar hojas_cotejo_items.

ALTER TABLE public.hojas_cotejo
  ADD COLUMN IF NOT EXISTS eliminado_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS eliminado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS eliminado_por_nombre TEXT,
  ADD COLUMN IF NOT EXISTS motivo_eliminacion TEXT;

CREATE INDEX IF NOT EXISTS idx_hojas_cotejo_active_actualizado
  ON public.hojas_cotejo (actualizado_en DESC)
  WHERE eliminado_en IS NULL;

CREATE INDEX IF NOT EXISTS idx_hojas_cotejo_trash_eliminado
  ON public.hojas_cotejo (eliminado_en DESC)
  WHERE eliminado_en IS NOT NULL;

COMMENT ON COLUMN public.hojas_cotejo.eliminado_en IS 'Timestamp de eliminación lógica (papelera). NULL indica hoja activa.';
COMMENT ON COLUMN public.hojas_cotejo.eliminado_por IS 'Usuario auth.users que movió la hoja a la papelera.';
COMMENT ON COLUMN public.hojas_cotejo.eliminado_por_nombre IS 'Nombre legible del operador que movió la hoja a la papelera.';
COMMENT ON COLUMN public.hojas_cotejo.motivo_eliminacion IS 'Motivo opcional al mover la hoja a la papelera.';
