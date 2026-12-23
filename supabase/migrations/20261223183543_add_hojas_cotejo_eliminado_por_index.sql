-- Índice parcial de cobertura para la FK hojas_cotejo_eliminado_por_fkey.
CREATE INDEX IF NOT EXISTS idx_hojas_cotejo_eliminado_por
  ON public.hojas_cotejo (eliminado_por)
  WHERE eliminado_por IS NOT NULL;
