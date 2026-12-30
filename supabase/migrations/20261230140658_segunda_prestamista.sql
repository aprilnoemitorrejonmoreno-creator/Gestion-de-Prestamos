create table cartera_priv.invitacion (
  puesto smallint primary key check (puesto=2),
  autora uuid not null references auth.users(id) on delete cascade,
  correo text not null,
  destinataria uuid references auth.users(id) on delete cascade,
  revision integer not null,
  creada timestamptz not null default now()
);
alter table cartera_priv.invitacion enable row level security;
revoke all on cartera_priv.invitacion from public,anon,authenticated;
create sequence cartera_priv.revision_invitacion;

-- Solo la función de servidor puede vincular un UUID generado por Auth.
create function public.cartera_segunda(actor_id uuid, accion text, correo_in text default null,
  version_in integer default null, invitada_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  inv cartera_priv.invitacion;
  lista boolean := false;
begin
  perform 1 from cartera_priv.accesos where puesto=1 and usuario=actor_id for update;
  if not found then raise exception 'Sin permiso'; end if;
  if exists(select 1 from cartera_priv.accesos where puesto=2) then
    return jsonb_build_object('estado','ocupado');
  end if;
  select * into inv from cartera_priv.invitacion where puesto=2 and autora=actor_id;
  if inv.destinataria is not null then
    select exists(select 1 from auth.users where id=inv.destinataria and lower(email)=inv.correo
      and email_confirmed_at is not null and deleted_at is null and not is_anonymous
      and invited_at is not null and encrypted_password <> '') into lista;
  end if;
  if accion <> 'estado' and version_in is distinct from inv.revision then
    raise exception 'Actualiza el estado';
  end if;
  if accion='reservar' then
    if lista or correo_in is null or length(correo_in)>254 or
       (inv.correo is not null and correo_in<>inv.correo) or
       exists(select 1 from auth.users where lower(email)=correo_in and
        (id=actor_id or email_confirmed_at is not null or invited_at is null)) then
      raise exception 'Correo no disponible';
    end if;
    if inv.creada > now()-interval '30 seconds' then raise exception 'Espera 30 segundos'; end if;
    insert into cartera_priv.invitacion values(2,actor_id,correo_in,null,
      nextval('cartera_priv.revision_invitacion'),now())
    on conflict (puesto) do update set autora=actor_id,correo=correo_in,
      creada=now(),revision=excluded.revision,destinataria=null returning * into inv;
  elsif accion='vincular' and inv.revision is not null then
    if not exists(select 1 from auth.users where id=invitada_id and id<>actor_id
      and lower(email)=inv.correo and invited_at is not null and deleted_at is null)
      then raise exception 'Invitación no válida'; end if;
    update cartera_priv.invitacion set destinataria=invitada_id where puesto=2;
    inv.destinataria:=invitada_id;
    insert into public.cartera_auditoria(actor,puesto,rol,tabla,accion)
      values(actor_id,1,'authenticated','cartera_invitaciones','INSERT');
  elsif accion in ('cancelar','aprobar') and inv.revision is not null then
    if accion='aprobar' then
      if not lista then raise exception 'Falta confirmar la cuenta'; end if;
      insert into cartera_priv.accesos values(2,inv.destinataria);
    end if;
    delete from cartera_priv.invitacion where puesto=2;
    insert into public.cartera_auditoria(actor,puesto,rol,tabla,accion)
      values(actor_id,1,'authenticated','cartera_invitaciones',case when accion='aprobar' then 'UPDATE' else 'DELETE' end);
    return jsonb_build_object('estado',case when accion='aprobar' then 'ocupado' else 'libre' end);
  elsif accion is distinct from 'estado' then
    raise exception 'Actualiza el estado';
  end if;
  return jsonb_build_object('estado',case when inv.revision is null then 'libre'
    when lista then 'lista' when inv.destinataria is null then 'incompleta' else 'pendiente' end,
    'correo',inv.correo,'version',inv.revision);
end $$;
revoke all on function public.cartera_segunda(uuid,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.cartera_segunda(uuid,text,text,integer,uuid) to service_role;
