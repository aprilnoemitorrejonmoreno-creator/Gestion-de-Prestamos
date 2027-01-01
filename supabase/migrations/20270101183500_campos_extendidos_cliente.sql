-- Agrega datos extendidos de identificación, domicilio, negocio, referencias y bienes a cartera_clientes.
-- Todas las columnas son nullable para conservar registros antiguos sin inventar valores;
-- la aplicación valida los campos obligatorios en altas y ediciones.

ALTER TABLE public.cartera_clientes
  ADD COLUMN IF NOT EXISTS documento_vencimiento date,
  ADD COLUMN IF NOT EXISTS domicilio_direccion text,
  ADD COLUMN IF NOT EXISTS domicilio_detalle text,
  ADD COLUMN IF NOT EXISTS negocio_direccion text,
  ADD COLUMN IF NOT EXISTS negocio_detalle text,
  ADD COLUMN IF NOT EXISTS actividad_economica text,
  ADD COLUMN IF NOT EXISTS actividad_inicio date,
  ADD COLUMN IF NOT EXISTS referencia_familiar text,
  ADD COLUMN IF NOT EXISTS referencia_comercial text,
  ADD COLUMN IF NOT EXISTS conyuge text,
  ADD COLUMN IF NOT EXISTS bienes_hogar text,
  ADD COLUMN IF NOT EXISTS bienes_negocio text;

ALTER TABLE public.cartera_clientes
  ADD CONSTRAINT cartera_clientes_documento_vencimiento_check
    CHECK (documento_vencimiento IS NULL OR documento_vencimiento BETWEEN DATE '1900-01-01' AND DATE '2100-12-31'),
  ADD CONSTRAINT cartera_clientes_domicilio_direccion_check
    CHECK (domicilio_direccion IS NULL OR (length(btrim(domicilio_direccion)) BETWEEN 1 AND 240)),
  ADD CONSTRAINT cartera_clientes_domicilio_detalle_check
    CHECK (domicilio_detalle IS NULL OR (length(btrim(domicilio_detalle)) BETWEEN 1 AND 500)),
  ADD CONSTRAINT cartera_clientes_negocio_direccion_check
    CHECK (negocio_direccion IS NULL OR (length(btrim(negocio_direccion)) BETWEEN 1 AND 240)),
  ADD CONSTRAINT cartera_clientes_negocio_detalle_check
    CHECK (negocio_detalle IS NULL OR (length(btrim(negocio_detalle)) BETWEEN 1 AND 500)),
  ADD CONSTRAINT cartera_clientes_actividad_economica_check
    CHECK (actividad_economica IS NULL OR (length(btrim(actividad_economica)) BETWEEN 1 AND 160)),
  ADD CONSTRAINT cartera_clientes_actividad_inicio_check
    CHECK (actividad_inicio IS NULL OR actividad_inicio BETWEEN DATE '1900-01-01' AND DATE '2100-12-31'),
  ADD CONSTRAINT cartera_clientes_referencia_familiar_check
    CHECK (referencia_familiar IS NULL OR length(referencia_familiar) <= 240),
  ADD CONSTRAINT cartera_clientes_referencia_comercial_check
    CHECK (referencia_comercial IS NULL OR length(referencia_comercial) <= 240),
  ADD CONSTRAINT cartera_clientes_conyuge_check
    CHECK (conyuge IS NULL OR length(conyuge) <= 160),
  ADD CONSTRAINT cartera_clientes_bienes_hogar_check
    CHECK (bienes_hogar IS NULL OR length(bienes_hogar) <= 600),
  ADD CONSTRAINT cartera_clientes_bienes_negocio_check
    CHECK (bienes_negocio IS NULL OR length(bienes_negocio) <= 600);

CREATE OR REPLACE FUNCTION cartera_priv.corregir(
  tipo text,
  registro integer,
  version_in integer,
  anular boolean,
  razon text,
  campos jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  rol_id smallint; pid integer; recibo public.cartera_pagos; prest public.cartera_prestamos;
  otros bigint; primera_fecha date; nueva_fecha date; nuevo_importe bigint;
  hoy_bo date := (now() at time zone 'America/La_Paz')::date;
  doc_venc date; act_ini date;
begin
  select puesto into rol_id from cartera_priv.accesos where usuario=auth.uid() and not bloqueada for share;
  if not found or anular is null or (anular and rol_id<>1) then raise exception 'Sin permiso' using errcode='42501'; end if;
  razon:=btrim(razon);
  if razon is null or length(razon) not between 1 and 240 or razon !~ '[^[:space:]]' then raise exception 'Indica el motivo del cambio.'; end if;
  if tipo='clientes' and not anular then
    if coalesce(campos->>'documento','') !~ '^[0-9]{8}$' or coalesce(campos->>'telefono','') !~ '^([0-9]{8})?$'
       or coalesce(campos->>'nombre','') !~ '^[[:alpha:] ÁÉÍÓÚÑÜáéíóúñü]+$' then raise exception 'Revisa los datos del cliente.'; end if;
    doc_venc := nullif(btrim(coalesce(campos->>'documento_vencimiento','')),'')::date;
    act_ini := nullif(btrim(coalesce(campos->>'actividad_inicio','')),'')::date;
    if act_ini is not null and act_ini > hoy_bo then
      raise exception 'La fecha de inicio de actividad no puede ser futura.';
    end if;
    update public.cartera_clientes set
      nombre=btrim(campos->>'nombre'),
      documento=campos->>'documento',
      telefono=coalesce(campos->>'telefono',''),
      correo=nullif(btrim(coalesce(campos->>'correo','')),''),
      documento_vencimiento=case when campos ? 'documento_vencimiento' then doc_venc else documento_vencimiento end,
      domicilio_direccion=case when campos ? 'domicilio_direccion' then nullif(btrim(coalesce(campos->>'domicilio_direccion','')),'') else domicilio_direccion end,
      domicilio_detalle=case when campos ? 'domicilio_detalle' then nullif(btrim(coalesce(campos->>'domicilio_detalle','')),'') else domicilio_detalle end,
      negocio_direccion=case when campos ? 'negocio_direccion' then nullif(btrim(coalesce(campos->>'negocio_direccion','')),'') else negocio_direccion end,
      negocio_detalle=case when campos ? 'negocio_detalle' then nullif(btrim(coalesce(campos->>'negocio_detalle','')),'') else negocio_detalle end,
      actividad_economica=case when campos ? 'actividad_economica' then nullif(btrim(coalesce(campos->>'actividad_economica','')),'') else actividad_economica end,
      actividad_inicio=case when campos ? 'actividad_inicio' then act_ini else actividad_inicio end,
      referencia_familiar=case when campos ? 'referencia_familiar' then nullif(btrim(coalesce(campos->>'referencia_familiar','')),'') else referencia_familiar end,
      referencia_comercial=case when campos ? 'referencia_comercial' then nullif(btrim(coalesce(campos->>'referencia_comercial','')),'') else referencia_comercial end,
      conyuge=case when campos ? 'conyuge' then nullif(btrim(coalesce(campos->>'conyuge','')),'') else conyuge end,
      bienes_hogar=case when campos ? 'bienes_hogar' then nullif(btrim(coalesce(campos->>'bienes_hogar','')),'') else bienes_hogar end,
      bienes_negocio=case when campos ? 'bienes_negocio' then nullif(btrim(coalesce(campos->>'bienes_negocio','')),'') else bienes_negocio end,
      motivo=razon,
      revision=revision+1
      where id=registro and revision=version_in;
    if not found then raise exception 'El cliente cambió. Actualiza la página.'; end if;
    return registro;
  end if;
  if tipo='pagos' then
    select prestamo into pid from public.cartera_pagos where id=registro;
  elsif tipo='prestamos' then pid:=registro;
  else raise exception 'Operación inválida.'; end if;
  perform pg_advisory_xact_lock(308010,pid);
  select * into prest from public.cartera_prestamos where id=pid and not anulado for update;
  if not found then raise exception 'Préstamo no disponible.'; end if;
  if tipo='pagos' then
    select * into recibo from public.cartera_pagos where id=registro and revision=version_in and not anulado for update;
    if not found then raise exception 'El pago cambió. Actualiza la página.'; end if;
    if anular then
      update public.cartera_pagos set anulado=true,revision=revision+1,motivo=razon where id=registro;
    else
      nueva_fecha:=(campos->>'fecha')::date;
      nuevo_importe:=(campos->>'importe')::bigint;
      if (nueva_fecha,nuevo_importe) is distinct from (recibo.fecha,recibo.importe) and exists(
        select 1 from public.cartera_pagos where prestamo=pid and not anulado and fecha=nueva_fecha and importe=nuevo_importe
      ) then raise exception 'Ya existe un pago con ese importe y fecha. Revisa el Kardex.'; end if;
      update public.cartera_pagos set importe=nuevo_importe,fecha=nueva_fecha,nota=coalesce(campos->>'nota',''),
        motivo=razon,revision=revision+1 where id=registro;
    end if;
  else
    if prest.revision is distinct from version_in then raise exception 'El préstamo cambió. Actualiza la página.'; end if;
    select coalesce(sum(importe),0),min(fecha) into otros,primera_fecha from public.cartera_pagos where prestamo=pid and not anulado;
    if anular then
      if otros>0 then raise exception 'Revisa y anula primero los pagos del préstamo.'; end if;
      update public.cartera_prestamos set anulado=true,motivo=razon,revision=revision+1 where id=pid;
    else
      update public.cartera_prestamos set capital=(campos->>'capital')::bigint,tasa=(campos->>'tasa')::integer,
        inicio=(campos->>'inicio')::date,primera=(campos->>'primera')::date,numero=(campos->>'numero')::integer,
        plan=campos->>'plan',motivo=razon,revision=revision+1 where id=pid returning * into prest;
      if prest.total<otros then raise exception 'El total acordado no puede ser menor que lo cobrado.'; end if;
      if prest.inicio>primera_fecha then raise exception 'La entrega no puede ser posterior al primer pago.'; end if;
    end if;
  end if;
  return registro;
end $function$;
