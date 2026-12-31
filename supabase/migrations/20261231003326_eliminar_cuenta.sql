-- Mantener la atribución de la auditoría sin guardar el correo ni credenciales.
create table cartera_priv.autores_historicos (
  usuario uuid primary key, puesto smallint not null unique, nombre text
);
alter table cartera_priv.autores_historicos enable row level security;
revoke all on cartera_priv.autores_historicos from public,anon,authenticated;

create function cartera_priv.archivar_autor() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into cartera_priv.autores_historicos(usuario,puesto,nombre)
    values(old.usuario,old.puesto,old.nombre);
  return old;
end $$;
revoke all on function cartera_priv.archivar_autor() from public,anon,authenticated;
create trigger conservar_autor before delete on cartera_priv.accesos
  for each row execute function cartera_priv.archivar_autor();

create or replace function cartera_priv.nombres() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(usuario,nombre) from (
    select usuario,nombre from cartera_priv.accesos
    union all select usuario,nombre from cartera_priv.autores_historicos
  ) as autores where exists(select 1 from cartera_priv.accesos where usuario=auth.uid() and not bloqueada)
$$;

create or replace function cartera_priv.perfil_interno(nuevo text) returns boolean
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
    select max(puesto)+1,uid,nombre_limpio from (
      select puesto from cartera_priv.accesos union all select puesto from cartera_priv.autores_historicos
    ) as puestos;
  return true;
end $$;

create or replace function cartera_priv.gestion_accesos(operacion text, destino uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  perform 1 from cartera_priv.accesos where usuario=actor and puesto=1 for update;
  if not found then raise exception 'Sin permiso' using errcode='42501'; end if;
  if operacion='eliminar_cuenta' then
    perform 1 from cartera_priv.accesos where usuario=destino and puesto<>1 and usuario<>actor for update;
    if not found then raise exception 'Actualiza la lista'; end if;
    -- La FK de accesos y las sesiones de Auth se eliminan en la misma transacción.
    delete from auth.users where id=destino;
    if not found then raise exception 'Actualiza la lista'; end if;
  elsif operacion in ('bloquear','reactivar') then
    update cartera_priv.accesos set bloqueada=(operacion='bloquear')
      where usuario=destino and puesto<>1 and retirada_en is null and bloqueada=(operacion='reactivar');
    if not found then raise exception 'Actualiza la lista'; end if;
  elsif operacion is distinct from 'estado' then
    raise exception 'Acción incorrecta';
  end if;
  return jsonb_build_object(
    'activas', coalesce((select jsonb_agg(jsonb_build_object('usuario',a.usuario,'nombre',a.nombre,
      'correo',u.email,'bloqueada',a.bloqueada) order by a.puesto)
      from cartera_priv.accesos a join auth.users u on u.id=a.usuario where a.puesto<>1 and a.retirada_en is null),'[]'),
    'pendientes',coalesce((select jsonb_agg(jsonb_build_object('correo',correo,'version',revision,
      'enviada',destinataria is not null) order by creada desc) from cartera_priv.invitacion where autora=actor),'[]'));
end $$;
