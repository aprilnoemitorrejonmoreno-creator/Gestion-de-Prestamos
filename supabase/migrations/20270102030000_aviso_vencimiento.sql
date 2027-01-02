-- Agrega días de aviso previo para resaltar cuotas próximas a vencer en el resumen y cronogramas.

ALTER TABLE public.cartera_ajustes
  ADD COLUMN IF NOT EXISTS aviso_dias integer NOT NULL DEFAULT 3;

ALTER TABLE public.cartera_ajustes
  DROP CONSTRAINT IF EXISTS cartera_ajustes_aviso_dias_check,
  ADD CONSTRAINT cartera_ajustes_aviso_dias_check
    CHECK (aviso_dias BETWEEN 0 AND 60);
