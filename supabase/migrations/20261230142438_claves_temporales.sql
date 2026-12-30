alter table cartera_priv.invitacion add column paquete text;
-- El paquete está cifrado con una clave aleatoria que solo recibe quien invita.
create function public.cartera_emitir(actor_id uuid, correo_in text, version_in integer,
  invitada_id uuid, paquete_in text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  resultado:=public.cartera_invitaciones(actor_id,'vincular',correo_in,version_in,invitada_id);
  update cartera_priv.invitacion set paquete=paquete_in
    where autora=actor_id and correo=correo_in and revision=version_in and destinataria=invitada_id;
  return resultado;
end $$;
revoke all on function public.cartera_emitir(uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.cartera_emitir(uuid,text,integer,uuid,text) to service_role;

create function public.cartera_temporal(correo_in text, huella text) returns text
language sql stable security definer set search_path='' as $$
  select i.paquete from cartera_priv.invitacion i join auth.users u on u.id=i.destinataria
    where i.correo=correo_in and length(huella)=64 and left(i.paquete,64)=huella
      and i.creada>now()-interval '60 minutes' and u.email_confirmed_at is null
      and u.deleted_at is null and exists(select 1 from cartera_priv.accesos where puesto=1 and usuario=i.autora)
$$;
revoke all on function public.cartera_temporal(text,text) from public,anon,authenticated;
grant execute on function public.cartera_temporal(text,text) to service_role;

create function cartera_priv.limpiar_clave() returns trigger language plpgsql set search_path='' as $$
begin
  if new.revision<>old.revision then new.paquete:=null; end if;
  return new;
end $$;
revoke all on function cartera_priv.limpiar_clave() from public,anon,authenticated;
create trigger limpiar_clave before update of revision on cartera_priv.invitacion
  for each row execute function cartera_priv.limpiar_clave();
