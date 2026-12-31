-- Baja de la membresía sin borrar identidades ni operaciones históricas.
alter table cartera_priv.accesos add column retirada_en timestamptz,
  add constraint retirada_sin_acceso check (retirada_en is null or (bloqueada and puesto<>1));

create or replace function cartera_priv.gestion_accesos(operacion text, destino uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  perform 1 from cartera_priv.accesos where usuario=actor and puesto=1 for update;
  if not found then raise exception 'Sin permiso' using errcode='42501'; end if;
  if operacion='eliminar' then
    update cartera_priv.accesos set bloqueada=true,retirada_en=clock_timestamp()
      where usuario=destino and puesto<>1 and retirada_en is null;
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
