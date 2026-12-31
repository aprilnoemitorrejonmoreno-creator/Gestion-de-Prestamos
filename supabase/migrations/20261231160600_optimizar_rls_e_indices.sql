-- Optimiza políticas RLS evaluando auth.uid() una sola vez por consulta (InitPlan)
-- y agrega índice faltante para la clave foránea cartera_priv.invitacion(autora).
alter policy lectura on public.cartera_clientes
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));
alter policy alta on public.cartera_clientes
  with check ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));

alter policy lectura on public.cartera_prestamos
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));
alter policy alta on public.cartera_prestamos
  with check ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));

alter policy lectura on public.cartera_pagos
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));
alter policy alta on public.cartera_pagos
  with check ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));

alter policy lectura on public.cartera_ajustes
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));
alter policy cambiar on public.cartera_ajustes
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))))
  with check ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));

alter policy lectura on public.cartera_auditoria
  using ((select exists(select 1 from cartera_priv.accesos where usuario = (select auth.uid()))));

create index if not exists invitacion_autora_idx on cartera_priv.invitacion(autora);
