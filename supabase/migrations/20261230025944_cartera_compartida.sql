create schema cartera_priv;
revoke all on schema cartera_priv from public, anon, authenticated;
grant usage on schema cartera_priv to authenticated;

create table cartera_priv.accesos (
 puesto smallint primary key check(puesto in (1,2)),
 usuario uuid unique not null references auth.users(id) on delete cascade
);
alter table cartera_priv.accesos enable row level security;
revoke all on cartera_priv.accesos from public,anon,authenticated;
grant select on cartera_priv.accesos to authenticated;
create policy propio on cartera_priv.accesos for select to authenticated using(usuario=(select auth.uid()));

create table public.cartera_clientes(
 id integer generated always as identity primary key,
 nombre text not null check(length(trim(nombre)) between 1 and 120),
 documento text not null unique check(length(trim(documento)) between 1 and 120 and documento=upper(trim(documento))),
 telefono text not null default '' check(length(telefono)<=120)
);
create table public.cartera_prestamos(
 id integer generated always as identity primary key,
 cliente integer not null references public.cartera_clientes,
 capital bigint not null check(capital between 1 and 999999999999),
 tasa integer not null check(tasa between 0 and 10000),
 inicio date not null check(inicio <= (now() at time zone 'America/La_Paz')::date and inicio >= date '1000-01-01'),
 primera date not null check(primera>inicio and primera<date '3000-01-01'),
 numero integer not null check(numero between 1 and 360 and numero<=capital),
 plan text not null check(plan in ('single','weekly','fortnight','monthly') and (plan='single')=(numero=1)),
 total bigint generated always as (capital+round(capital::numeric*tasa/10000)::bigint) stored
);
create index cartera_por_cliente on public.cartera_prestamos(cliente);
create table public.cartera_pagos(
 id integer generated always as identity primary key,
 prestamo integer not null references public.cartera_prestamos,
 importe bigint not null check(importe between 1 and 1999999999998),
 fecha date not null,
 nota text not null default '' check(length(nota)<=240)
);
create index cartera_por_prestamo on public.cartera_pagos(prestamo,fecha,id);
create table public.cartera_ajustes(
 id integer primary key check(id=1),
 moneda text not null default 'BOB' check(moneda='BOB'),
 simbolo text not null default 'Bs' check(simbolo in ('Bs','BOB')),
 dias integer not null default 0 check(dias between 0 and 365),
 metodo text not null default 'proporcional' check(metodo in ('proporcional','capital','interes')),
 plan text not null default 'single' check(plan in ('single','weekly','fortnight','monthly'))
);
insert into public.cartera_ajustes(id) values(1);
create table public.cartera_auditoria(
 id bigint generated always as identity primary key,
 momento timestamptz not null default clock_timestamp(),
 actor uuid, puesto smallint, rol text not null,
 tabla text not null, accion text not null, anterior jsonb, posterior jsonb
);
create index cartera_eventos on public.cartera_auditoria(momento desc);

do $$
declare t text;
begin
 foreach t in array array['cartera_clientes','cartera_prestamos','cartera_pagos','cartera_ajustes','cartera_auditoria'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated,public',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy lectura on public.%I for select to authenticated using ((select exists(select 1 from cartera_priv.accesos where usuario=auth.uid())))',t);
 if t in ('cartera_clientes','cartera_prestamos','cartera_pagos') then
 execute format('grant insert on public.%I to authenticated',t);
 execute format('create policy alta on public.%I for insert to authenticated with check ((select exists(select 1 from cartera_priv.accesos where usuario=auth.uid())))',t);
 end if;
 end loop;
end $$;
grant update(simbolo,dias,metodo,plan) on public.cartera_ajustes to authenticated;
create policy cambiar on public.cartera_ajustes for update to authenticated
using((select exists(select 1 from cartera_priv.accesos where usuario=auth.uid())))
with check((select exists(select 1 from cartera_priv.accesos where usuario=auth.uid())));

create function cartera_priv.validar_pago() returns trigger language plpgsql set search_path='' as $$
declare p public.cartera_prestamos;
begin
 perform pg_advisory_xact_lock(308010,new.prestamo);
 select * into strict p from public.cartera_prestamos where id=new.prestamo;
 if new.fecha<p.inicio or new.fecha>(now() at time zone 'America/La_Paz')::date then
 raise exception 'Fecha de pago inválida'; end if;
 if new.importe+(select coalesce(sum(importe),0) from public.cartera_pagos where prestamo=p.id)>p.total then
 raise exception 'El pago supera el saldo pendiente'; end if;
 return new;
end $$;
create trigger validar before insert on public.cartera_pagos for each row execute function cartera_priv.validar_pago();

create function cartera_priv.registrar() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); slot smallint;
begin
 select puesto into slot from cartera_priv.accesos where usuario=uid;
 if tg_table_name<>'accesos' and slot is null then raise exception 'Acceso denegado'; end if;
 insert into public.cartera_auditoria(actor,puesto,rol,tabla,accion,anterior,posterior)
 values(uid,slot,session_user,tg_table_name,tg_op,to_jsonb(old),to_jsonb(new));
 return null;
end $$;
revoke execute on function cartera_priv.registrar(),cartera_priv.validar_pago() from public,anon,authenticated;
create trigger actividad after insert or update or delete on cartera_priv.accesos for each row execute function cartera_priv.registrar();
create trigger actividad after insert or update or delete on public.cartera_clientes for each row execute function cartera_priv.registrar();
create trigger actividad after insert or update or delete on public.cartera_prestamos for each row execute function cartera_priv.registrar();
create trigger actividad after insert or update or delete on public.cartera_pagos for each row execute function cartera_priv.registrar();
create trigger actividad after insert or update or delete on public.cartera_ajustes for each row execute function cartera_priv.registrar();

create function public.cartera_estado() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'hoy',(now() at time zone 'America/La_Paz')::date,
 'puesto',a.puesto,
 'ajustes',(select to_jsonb(s) from public.cartera_ajustes s),
 'clientes',coalesce((select jsonb_agg(c order by c.nombre) from public.cartera_clientes c),'[]'),
 'prestamos',coalesce((select jsonb_agg(p order by p.id desc) from public.cartera_prestamos p),'[]'),
 'pagos',coalesce((select jsonb_agg(x order by x.fecha,x.id) from public.cartera_pagos x),'[]'),
 'actividad',coalesce((select jsonb_agg(e order by e.id desc) from
 (select id,momento,puesto,tabla,accion,coalesce(posterior,anterior)->>'id' as registro from public.cartera_auditoria order by id desc limit 100) e),'[]')
 ) from cartera_priv.accesos a where usuario=(select auth.uid())
$$;
revoke execute on function public.cartera_estado() from public,anon;
grant execute on function public.cartera_estado() to authenticated;
