alter table cartera_priv.accesos add column bloqueada boolean not null default false,
  add constraint administradora_activa check (puesto <> 1 or not bloqueada);

-- Todas las políticas de la cartera consultan esta fila con los permisos del usuario.
alter policy propio on cartera_priv.accesos using (usuario=(select auth.uid()) and not bloqueada);

create or replace function cartera_priv.nombres() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(usuario,nombre) from cartera_priv.accesos
    where exists(select 1 from cartera_priv.accesos where usuario=auth.uid() and not bloqueada)
$$;

alter function cartera_priv.perfil(text) rename to perfil_interno;
revoke execute on function cartera_priv.perfil_interno(text) from public,anon,authenticated;
create function cartera_priv.perfil(nuevo text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from cartera_priv.accesos where usuario=auth.uid() and bloqueada) then
    return false;
  end if;
  return cartera_priv.perfil_interno(nuevo);
end $$;
revoke all on function cartera_priv.perfil(text) from public,anon;
grant execute on function cartera_priv.perfil(text) to authenticated;

create function cartera_priv.gestion_accesos(operacion text, destino uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  perform 1 from cartera_priv.accesos where usuario=actor and puesto=1 for update;
  if not found then raise exception 'Sin permiso' using errcode='42501'; end if;
  if operacion in ('bloquear','reactivar') then
    update cartera_priv.accesos set bloqueada=(operacion='bloquear')
      where usuario=destino and puesto<>1 and bloqueada=(operacion='reactivar');
    if not found then raise exception 'Actualiza la lista'; end if;
  elsif operacion is distinct from 'estado' then
    raise exception 'Acción incorrecta';
  end if;
  return jsonb_build_object(
    'activas', coalesce((select jsonb_agg(jsonb_build_object('usuario',a.usuario,'nombre',a.nombre,
      'correo',u.email,'bloqueada',a.bloqueada) order by a.puesto)
      from cartera_priv.accesos a join auth.users u on u.id=a.usuario where a.puesto<>1),'[]'),
    'pendientes',coalesce((select jsonb_agg(jsonb_build_object('correo',correo,'version',revision,
      'enviada',destinataria is not null) order by creada desc) from cartera_priv.invitacion where autora=actor),'[]'));
end $$;
create function public.cartera_gestion_accesos(operacion text, destino uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select cartera_priv.gestion_accesos(operacion,destino)
$$;
revoke all on function cartera_priv.gestion_accesos(text,uuid),public.cartera_gestion_accesos(text,uuid) from public,anon;
grant execute on function cartera_priv.gestion_accesos(text,uuid),public.cartera_gestion_accesos(text,uuid) to authenticated;
