-- Ejecutar una vez por invitada. Asignar únicamente un puesto libre.
do $$
declare
  destino smallint := 1;
  cuenta uuid := null;
begin
  if destino not in (1, 2) or cuenta is null then
    raise exception 'Completa el puesto y el UUID de la invitada';
  end if;
  if not exists (select 1 from auth.users where id = cuenta
    and email_confirmed_at is not null and not is_anonymous and deleted_at is null) then
    raise exception 'Falta confirmar la cuenta';
  end if;
  insert into cartera_priv.accesos(puesto, usuario) values (destino, cuenta);
end $$;
