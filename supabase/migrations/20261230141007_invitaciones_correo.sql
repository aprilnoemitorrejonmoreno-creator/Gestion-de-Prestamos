alter table cartera_priv.accesos drop constraint accesos_puesto_check;
alter table cartera_priv.accesos add constraint puesto_positivo check (puesto>0),
  add column nombre text check (length(nombre) between 2 and 80);
drop function public.cartera_segunda(uuid,text,text,integer,uuid);
alter table cartera_priv.invitacion drop column puesto,
  add primary key(correo), add unique(destinataria);

create function public.cartera_invitaciones(actor_id uuid, accion text, correo_in text default null,
  version_in integer default null, invitada_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare inv cartera_priv.invitacion;
begin
  perform 1 from cartera_priv.accesos where puesto=1 and usuario=actor_id for update;
  if not found then raise exception 'Sin permiso'; end if;
  if accion='reservar' then
    if correo_in is null or length(correo_in)>254 or exists(
      select 1 from auth.users where lower(email)=correo_in and
       (id=actor_id or email_confirmed_at is not null or invited_at is null)) then
      raise exception 'Correo no disponible';
    end if;
    if exists(select 1 from cartera_priv.invitacion where correo=correo_in and creada>now()-interval '60 seconds')
      then raise exception 'Espera un minuto'; end if;
    insert into cartera_priv.invitacion(autora,correo,revision)
      values(actor_id,correo_in,nextval('cartera_priv.revision_invitacion'))
      on conflict(correo) do update set creada=now(),revision=excluded.revision,autora=actor_id
      returning * into inv;
    return jsonb_build_object('version',inv.revision);
  elsif accion in ('vincular','cancelar','fallo') then
    select * into inv from cartera_priv.invitacion where correo=correo_in and autora=actor_id and revision=version_in for update;
    if not found then raise exception 'Actualiza el estado'; end if;
    if accion='vincular' then
      if not exists(select 1 from auth.users where id=invitada_id and id<>actor_id and
        lower(email)=inv.correo and invited_at is not null and deleted_at is null and not is_anonymous)
        then raise exception 'Cuenta incorrecta'; end if;
      update cartera_priv.invitacion set destinataria=invitada_id where correo=inv.correo;
    elsif accion='cancelar' or inv.destinataria is null then
      delete from cartera_priv.invitacion where correo=inv.correo;
    end if;
    if accion<>'fallo' then
      insert into public.cartera_auditoria(actor,puesto,rol,tabla,accion)
        values(actor_id,1,'authenticated','cartera_invitaciones',case when accion='cancelar' then 'DELETE' else 'INSERT' end);
    end if;
  elsif accion is distinct from 'estado' then raise exception 'Acción incorrecta';
  end if;
  return jsonb_build_object(
    'pendientes',coalesce((select jsonb_agg(jsonb_build_object('correo',correo,'version',revision,'enviada',destinataria is not null)
      order by creada desc) from cartera_priv.invitacion where autora=actor_id),'[]'),
    'activas',coalesce((select jsonb_agg(jsonb_build_object('nombre',a.nombre,'correo',u.email) order by a.puesto)
      from cartera_priv.accesos a join auth.users u on u.id=a.usuario where a.puesto<>1),'[]'));
end $$;
revoke all on function public.cartera_invitaciones(uuid,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.cartera_invitaciones(uuid,text,text,integer,uuid) to service_role;

create function cartera_priv.perfil(nuevo text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); nombre_limpio text:=btrim(regexp_replace(nuevo,'[[:space:]]+',' ','g'));
begin
  if uid is null or nuevo is null or length(nombre_limpio) not between 2 and 80 then
    raise exception 'Nombre no válido';
  end if;
  if exists(select 1 from cartera_priv.accesos where usuario=uid) then
    update cartera_priv.accesos set nombre=nombre_limpio where usuario=uid and nombre is distinct from nombre_limpio;
    return true;
  end if;
  -- Serializa las altas. La identidad procede de Auth, nunca del formulario.
  perform 1 from cartera_priv.accesos where puesto=1 for update;
  delete from cartera_priv.invitacion i using auth.users u
    where i.destinataria=uid and u.id=uid and i.correo=lower(u.email)
    and i.autora=(select usuario from cartera_priv.accesos where puesto=1)
    and u.email_confirmed_at is not null and u.invited_at is not null
    and u.encrypted_password <> '' and not u.is_anonymous and u.deleted_at is null;
  if not found then return false; end if;
  insert into cartera_priv.accesos(puesto,usuario,nombre)
    select max(puesto)+1,uid,nombre_limpio from cartera_priv.accesos;
  return true;
end $$;
create function public.cartera_perfil(nuevo text) returns boolean
language sql security invoker set search_path='' as $$ select cartera_priv.perfil(nuevo) $$;
create function cartera_priv.nombres() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(usuario,nombre) from cartera_priv.accesos
    where exists(select 1 from cartera_priv.accesos where usuario=auth.uid())
$$;
revoke all on function public.cartera_perfil(text),cartera_priv.perfil(text),cartera_priv.nombres() from public,anon;
grant execute on function public.cartera_perfil(text),cartera_priv.perfil(text),cartera_priv.nombres() to authenticated;
create or replace function public.cartera_estado() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'hoy',(now() at time zone 'America/La_Paz')::date,
 'puesto',a.puesto,'nombre',a.nombre,
 'ajustes',(select to_jsonb(s) from public.cartera_ajustes s),
 'clientes',coalesce((select jsonb_agg(c order by c.nombre) from public.cartera_clientes c),'[]'),
 'prestamos',coalesce((select jsonb_agg(p order by p.id desc) from public.cartera_prestamos p),'[]'),
 'pagos',coalesce((select jsonb_agg(x order by x.fecha,x.id) from public.cartera_pagos x),'[]'),
 'actividad',coalesce((select jsonb_agg(e order by e.id desc) from
 (select id,momento,puesto,tabla,accion,(select cartera_priv.nombres())->>actor::text as usuario,coalesce(posterior,anterior)->>'id' as registro from public.cartera_auditoria order by id desc limit 100) e),'[]')
 ) from cartera_priv.accesos a where usuario=(select auth.uid())
$$;
revoke execute on function public.cartera_estado() from public,anon;
grant execute on function public.cartera_estado() to authenticated;
