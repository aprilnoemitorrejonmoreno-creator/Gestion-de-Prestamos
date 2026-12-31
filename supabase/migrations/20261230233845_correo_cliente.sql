alter table public.cartera_clientes
  add column correo text check (correo is null or
    (length(correo) <= 254 and correo ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'));
