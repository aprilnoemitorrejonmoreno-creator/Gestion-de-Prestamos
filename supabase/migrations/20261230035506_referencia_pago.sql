-- Los recibos anteriores conservan NULL y también cuentan en la validación.
alter table public.cartera_pagos add column repeticion integer;
alter table public.cartera_pagos alter column repeticion set default 0;
create unique index cartera_recibo_unico on public.cartera_pagos(prestamo,fecha,importe,repeticion);

create function cartera_priv.comprobar_recibo() returns trigger
language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(308010,new.prestamo);
 if new.repeticion is distinct from (select count(*) from public.cartera_pagos
    where prestamo=new.prestamo and fecha=new.fecha and importe=new.importe) then
   raise exception 'Pago coincidente. Actualiza la página y revisa el Kardex.';
 end if;
 return new;
end $$;
revoke execute on function cartera_priv.comprobar_recibo() from public, anon, authenticated;
create trigger comprobar_recibo before insert on public.cartera_pagos
for each row execute function cartera_priv.comprobar_recibo();
