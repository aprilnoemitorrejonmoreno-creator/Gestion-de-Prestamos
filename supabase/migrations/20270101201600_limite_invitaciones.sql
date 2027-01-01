-- Limita la cartera a un máximo de 2 cuentas invitadas (3 cuentas en total contando a la administradora).
-- Permite regenerar la clave temporal de una invitación pendiente existente sin ocupar un cupo extra.

CREATE OR REPLACE FUNCTION public.cartera_invitaciones(
  actor_id uuid,
  accion text,
  correo_in text DEFAULT NULL::text,
  version_in integer DEFAULT NULL::integer,
  invitada_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  inv cartera_priv.invitacion;
  cancelada_uuid uuid := null;
  max_invitadas constant integer := 2;
  usados integer := 0;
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
    if not exists(select 1 from cartera_priv.invitacion where autora=actor_id and correo=correo_in) then
      select (
        (select count(*) from cartera_priv.accesos where puesto<>1 and retirada_en is null)
        + (select count(*) from cartera_priv.invitacion where autora=actor_id)
      )::integer into usados;
      if usados >= max_invitadas then
        raise exception 'Límite alcanzado';
      end if;
    end if;
    insert into cartera_priv.invitacion(autora,correo,revision)
      values(actor_id,correo_in,nextval('cartera_priv.revision_invitacion'))
      on conflict(correo) do update set creada=now(),revision=excluded.revision,autora=actor_id
      returning * into inv;
    return jsonb_build_object('version',inv.revision,'limite',max_invitadas);
  elsif accion in ('vincular','cancelar','fallo') then
    select * into inv from cartera_priv.invitacion where correo=correo_in and autora=actor_id and revision=version_in for update;
    if not found then raise exception 'Actualiza el estado'; end if;
    if accion='vincular' then
      if not exists(select 1 from auth.users where id=invitada_id and id<>actor_id and
        lower(email)=inv.correo and invited_at is not null and deleted_at is null and not is_anonymous)
        then raise exception 'Cuenta incorrecta'; end if;
      update cartera_priv.invitacion set destinataria=invitada_id where correo=inv.correo;
    elsif accion='cancelar' or inv.destinataria is null then
      if accion='cancelar' and inv.destinataria is not null
        and not exists(select 1 from cartera_priv.accesos where usuario=inv.destinataria) then
        cancelada_uuid := inv.destinataria;
      end if;
      delete from cartera_priv.invitacion where correo=inv.correo;
    end if;
    if accion<>'fallo' then
      insert into public.cartera_auditoria(actor,puesto,rol,tabla,accion)
        values(actor_id,1,'authenticated','cartera_invitaciones',case when accion='cancelar' then 'DELETE' else 'INSERT' end);
    end if;
  elsif accion is distinct from 'estado' then raise exception 'Acción incorrecta';
  end if;
  return jsonb_build_object(
    'limite',max_invitadas,
    'pendientes',coalesce((select jsonb_agg(jsonb_build_object('correo',correo,'version',revision,'enviada',destinataria is not null)
      order by creada desc) from cartera_priv.invitacion where autora=actor_id),'[]'),
    'activas',coalesce((select jsonb_agg(jsonb_build_object('nombre',a.nombre,'correo',u.email) order by a.puesto)
      from cartera_priv.accesos a join auth.users u on u.id=a.usuario where a.puesto<>1 and a.retirada_en is null),'[]'))
    || case when cancelada_uuid is not null then jsonb_build_object('cancelada_id', cancelada_uuid) else '{}'::jsonb end;
end $function$;
