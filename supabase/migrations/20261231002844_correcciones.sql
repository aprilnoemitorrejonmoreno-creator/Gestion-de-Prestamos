-- Las correcciones conservan el registro original en cartera_auditoria.
alter table public.cartera_clientes add column revision integer not null default 0, add column motivo text;
alter table public.cartera_prestamos add column revision integer not null default 0, add column motivo text,
  add column anulado boolean not null default false;
alter table public.cartera_pagos add column revision integer not null default 0, add column motivo text,
  add column anulado boolean not null default false;

create policy clientes_nuevos on public.cartera_clientes as restrictive for insert to authenticated
  with check (revision=0 and motivo is null);
create policy prestamos_nuevos on public.cartera_prestamos as restrictive for insert to authenticated
  with check (revision=0 and motivo is null and not anulado);
create policy pagos_nuevos on public.cartera_pagos as restrictive for insert to authenticated
  with check (revision=0 and motivo is null and not anulado);
create policy prestamos_vigentes on public.cartera_prestamos as restrictive for select to authenticated using(not anulado);
create policy pagos_vigentes on public.cartera_pagos as restrictive for select to authenticated using(not anulado);

drop index public.cartera_recibo_unico;
create unique index cartera_recibo_unico on public.cartera_pagos(prestamo,fecha,importe,repeticion) where not anulado;
create or replace function cartera_priv.comprobar_recibo() returns trigger
language plpgsql set search_path='' as $$
declare cantidad integer; siguiente integer;
begin
 perform pg_advisory_xact_lock(308010,new.prestamo);
 select count(*),coalesce(max(repeticion),-1)+1 into cantidad,siguiente from public.cartera_pagos
    where prestamo=new.prestamo and fecha=new.fecha and importe=new.importe and not anulado;
 if new.repeticion is distinct from cantidad then
   raise exception 'Pago coincidente. Actualiza la página y revisa el Kardex.';
 end if;
 new.repeticion:=greatest(cantidad,siguiente);
 return new;
end $$;

create or replace function cartera_priv.validar_pago() returns trigger language plpgsql set search_path='' as $$
declare p public.cartera_prestamos;
begin
 perform pg_advisory_xact_lock(308010,new.prestamo);
 select * into p from public.cartera_prestamos where id=new.prestamo and not anulado;
 if not found then raise exception 'Préstamo no disponible.'; end if;
 if new.fecha<p.inicio or new.fecha>(now() at time zone 'America/La_Paz')::date then
 raise exception 'Fecha de pago inválida.'; end if;
 if new.importe+(select coalesce(sum(importe),0) from public.cartera_pagos
   where prestamo=p.id and not anulado and id<>new.id)>p.total then
 raise exception 'El pago supera el saldo pendiente.'; end if;
 return new;
end $$;
create trigger validar_edicion before update on public.cartera_pagos
 for each row when (not new.anulado) execute function cartera_priv.validar_pago();

create function cartera_priv.corregir(tipo text, registro integer, version_in integer, anular boolean, razon text, campos jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  rol_id smallint; pid integer; recibo public.cartera_pagos; prest public.cartera_prestamos;
  otros bigint; primera_fecha date; nueva_fecha date; nuevo_importe bigint;
begin
  select puesto into rol_id from cartera_priv.accesos where usuario=auth.uid() and not bloqueada for share;
  if not found or anular is null or (anular and rol_id<>1) then raise exception 'Sin permiso' using errcode='42501'; end if;
  razon:=btrim(razon);
  if razon is null or length(razon) not between 1 and 240 or razon !~ '[^[:space:]]' then raise exception 'Indica el motivo del cambio.'; end if;
  if tipo='clientes' and not anular then
    if coalesce(campos->>'documento','') !~ '^[0-9]{8}$' or coalesce(campos->>'telefono','') !~ '^([0-9]{8})?$'
       or coalesce(campos->>'nombre','') !~ '^[[:alpha:] ÁÉÍÓÚÑÜáéíóúñü]+$' then raise exception 'Revisa los datos del cliente.'; end if;
    update public.cartera_clientes set nombre=btrim(campos->>'nombre'),documento=campos->>'documento',
      telefono=coalesce(campos->>'telefono',''),correo=nullif(campos->>'correo',''),motivo=razon,revision=revision+1
      where id=registro and revision=version_in;
    if not found then raise exception 'El cliente cambió. Actualiza la página.'; end if;
    return registro;
  end if;
  if tipo='pagos' then
    select prestamo into pid from public.cartera_pagos where id=registro;
  elsif tipo='prestamos' then pid:=registro;
  else raise exception 'Operación inválida.'; end if;
  perform pg_advisory_xact_lock(308010,pid);
  select * into prest from public.cartera_prestamos where id=pid and not anulado for update;
  if not found then raise exception 'Préstamo no disponible.'; end if;
  if tipo='pagos' then
    select * into recibo from public.cartera_pagos where id=registro and revision=version_in and not anulado for update;
    if not found then raise exception 'El pago cambió. Actualiza la página.'; end if;
    if anular then
      update public.cartera_pagos set anulado=true,revision=revision+1,motivo=razon where id=registro;
    else
      nueva_fecha:=(campos->>'fecha')::date;
      nuevo_importe:=(campos->>'importe')::bigint;
      if (nueva_fecha,nuevo_importe) is distinct from (recibo.fecha,recibo.importe) and exists(
        select 1 from public.cartera_pagos where prestamo=pid and not anulado and fecha=nueva_fecha and importe=nuevo_importe
      ) then raise exception 'Ya existe un pago con ese importe y fecha. Revisa el Kardex.'; end if;
      update public.cartera_pagos set importe=nuevo_importe,fecha=nueva_fecha,nota=coalesce(campos->>'nota',''),
        motivo=razon,revision=revision+1 where id=registro;
    end if;
  else
    if prest.revision is distinct from version_in then raise exception 'El préstamo cambió. Actualiza la página.'; end if;
    select coalesce(sum(importe),0),min(fecha) into otros,primera_fecha from public.cartera_pagos where prestamo=pid and not anulado;
    if anular then
      if otros>0 then raise exception 'Revisa y anula primero los pagos del préstamo.'; end if;
      update public.cartera_prestamos set anulado=true,motivo=razon,revision=revision+1 where id=pid;
    else
      update public.cartera_prestamos set capital=(campos->>'capital')::bigint,tasa=(campos->>'tasa')::integer,
        inicio=(campos->>'inicio')::date,primera=(campos->>'primera')::date,numero=(campos->>'numero')::integer,
        plan=campos->>'plan',motivo=razon,revision=revision+1 where id=pid returning * into prest;
      if prest.total<otros then raise exception 'El total acordado no puede ser menor que lo cobrado.'; end if;
      if prest.inicio>primera_fecha then raise exception 'La entrega no puede ser posterior al primer pago.'; end if;
    end if;
  end if;
  return registro;
end $$;

create function public.cartera_corregir(tipo text, registro integer, version_in integer, anular boolean, razon text, campos jsonb)
returns integer language sql security invoker set search_path='' as $$
  select cartera_priv.corregir(tipo,registro,version_in,anular,razon,campos)
$$;
revoke all on function cartera_priv.corregir(text,integer,integer,boolean,text,jsonb),
  public.cartera_corregir(text,integer,integer,boolean,text,jsonb) from public,anon;
grant execute on function cartera_priv.corregir(text,integer,integer,boolean,text,jsonb),
  public.cartera_corregir(text,integer,integer,boolean,text,jsonb) to authenticated;

create or replace function public.cartera_estado() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'hoy',(now() at time zone 'America/La_Paz')::date,
 'puesto',a.puesto,'nombre',a.nombre,
 'ajustes',(select to_jsonb(s) from public.cartera_ajustes s),
 'clientes',coalesce((select jsonb_agg(c order by c.nombre) from public.cartera_clientes c),'[]'),
 'prestamos',coalesce((select jsonb_agg(p order by p.id desc) from public.cartera_prestamos p),'[]'),
 'pagos',coalesce((select jsonb_agg(x order by x.fecha,x.id) from public.cartera_pagos x),'[]'),
 'actividad',coalesce((select jsonb_agg(e order by e.id desc) from
 (select id,momento,puesto,tabla,accion,(select cartera_priv.nombres())->>actor::text as usuario,coalesce(posterior,anterior)->>'id' as registro,
   case when accion='UPDATE' and tabla in ('cartera_clientes','cartera_prestamos','cartera_pagos') then
     jsonb_build_object('motivo',posterior->>'motivo','anulado',posterior->'anulado',
    'importe_anulado',case when posterior->>'anulado'='true' then coalesce(anterior->'importe',anterior->'total') end,
    'cambios',(select jsonb_object_agg(k,jsonb_build_array(anterior->k,posterior->k))
          from jsonb_object_keys(posterior) k where k not in ('motivo','revision','repeticion','anulado')
          and anterior->k is distinct from posterior->k)) end as correccion
   from public.cartera_auditoria order by id desc limit 100) e),'[]')
 ) from cartera_priv.accesos a where usuario=(select auth.uid())
$$;
revoke execute on function public.cartera_estado() from public,anon;
grant execute on function public.cartera_estado() to authenticated;
