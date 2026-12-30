-- Ejecutar en la instancia local después de la migración. Solo lectura.

do $$
declare t text;
begin
 foreach t in array array['cartera_clientes','cartera_prestamos','cartera_pagos','cartera_ajustes','cartera_auditoria'] loop
 if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass)
 or has_table_privilege('anon','public.'||t,'select,insert,update,delete')
 then raise exception 'Falta protección para %',t; end if;
 end loop;
 if has_table_privilege('authenticated','cartera_priv.accesos','insert,update,delete')
 or has_table_privilege('authenticated','public.cartera_auditoria','insert,update,delete')
 then raise exception 'Permisos administrativos inesperados'; end if;
execute 'set local role authenticated';
 if public.cartera_estado() is not null or exists(select from public.cartera_clientes)
 then raise exception 'Se filtraron registros sin identidad'; end if;
end $$;


