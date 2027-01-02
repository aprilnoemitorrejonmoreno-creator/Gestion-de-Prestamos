-- Restringe las formas de pago permitidas a cuotas semanales, quincenales y mensuales (sin pago único).
-- Actualiza la configuración predeterminada si aún estaba en 'single'.

ALTER TABLE public.cartera_ajustes DISABLE TRIGGER actividad;
UPDATE public.cartera_ajustes
SET plan = 'monthly'
WHERE plan NOT IN ('weekly', 'fortnight', 'monthly');
ALTER TABLE public.cartera_ajustes ENABLE TRIGGER actividad;

ALTER TABLE public.cartera_ajustes
  ALTER COLUMN plan SET DEFAULT 'monthly';

ALTER TABLE public.cartera_ajustes
  DROP CONSTRAINT IF EXISTS cartera_ajustes_plan_check;

ALTER TABLE public.cartera_ajustes
  ADD CONSTRAINT cartera_ajustes_plan_check
    CHECK (plan IN ('weekly', 'fortnight', 'monthly'));

ALTER TABLE public.cartera_prestamos
  DROP CONSTRAINT IF EXISTS cartera_prestamos_plan_check;

ALTER TABLE public.cartera_prestamos
  ADD CONSTRAINT cartera_prestamos_plan_check
    CHECK (plan IN ('weekly', 'fortnight', 'monthly') AND numero >= 2);
