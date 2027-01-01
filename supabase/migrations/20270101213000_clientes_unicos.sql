-- Garantiza unicidad real en base de datos para nombre, teléfono y correo en clientes.
-- La cédula de identidad (documento) ya cuenta con restricción UNIQUE desde la migración inicial.
-- Comparaciones insensibles a mayúsculas/minúsculas y espacios repetidos en nombre y correo.

CREATE UNIQUE INDEX IF NOT EXISTS cartera_clientes_nombre_unico
  ON public.cartera_clientes (lower(regexp_replace(btrim(nombre), '\s+', ' ', 'g')));

CREATE UNIQUE INDEX IF NOT EXISTS cartera_clientes_telefono_unico
  ON public.cartera_clientes (btrim(telefono))
  WHERE btrim(coalesce(telefono, '')) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS cartera_clientes_correo_unico
  ON public.cartera_clientes (lower(btrim(correo)))
  WHERE btrim(coalesce(correo, '')) <> '';
