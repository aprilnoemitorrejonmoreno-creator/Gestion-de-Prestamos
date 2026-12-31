-- Una huella por cuenta. No se almacenan códigos, sesiones ni contraseñas.
create table cartera_priv.permisos_recuperacion (
  usuario uuid primary key references auth.users(id) on delete cascade,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  vence timestamptz not null
);
alter table cartera_priv.permisos_recuperacion enable row level security;
revoke all on cartera_priv.permisos_recuperacion from public,anon,authenticated;

create function cartera_priv.permiso_recuperacion(huella_in text, consumir boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare titular uuid:=auth.uid();
begin
  if titular is null or not exists(select 1 from cartera_priv.accesos
    where usuario=titular and not bloqueada) then return false; end if;
  if consumir then
    delete from cartera_priv.permisos_recuperacion
      where usuario=titular and huella=huella_in and vence>clock_timestamp();
    return found;
  end if;
  insert into cartera_priv.permisos_recuperacion(usuario,huella,vence)
    values(titular,huella_in,clock_timestamp()+interval '5 minutes')
    on conflict(usuario) do update set huella=excluded.huella,vence=excluded.vence;
  return true;
end $$;
create function public.cartera_permiso_recuperacion(huella_in text, consumir boolean)
returns boolean language sql security invoker set search_path='' as $$
  select cartera_priv.permiso_recuperacion(huella_in,consumir)
$$;
revoke all on function public.cartera_permiso_recuperacion(text,boolean),cartera_priv.permiso_recuperacion(text,boolean) from public,anon;
grant execute on function public.cartera_permiso_recuperacion(text,boolean),cartera_priv.permiso_recuperacion(text,boolean) to authenticated;
