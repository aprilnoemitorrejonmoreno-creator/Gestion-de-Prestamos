-- Igual que cartera_prestamos.tasa, en centésimas de porcentaje.
alter table public.cartera_ajustes
  add column tasa_inicial integer not null default 0
  check (tasa_inicial between 0 and 10000);

grant update (tasa_inicial) on public.cartera_ajustes to authenticated;
