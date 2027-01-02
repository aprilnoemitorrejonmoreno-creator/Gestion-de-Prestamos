-- Agrega soporte de tipo de interés simple ('mensual', 'anual', 'fijo') y plazo_meses
-- en public.cartera_prestamos, conservando intactos los préstamos históricos y sus totales.

ALTER TABLE public.cartera_prestamos
  ADD COLUMN IF NOT EXISTS tipo_interes text NOT NULL DEFAULT 'fijo',
  ADD COLUMN IF NOT EXISTS plazo_meses numeric(6,2);

ALTER TABLE public.cartera_prestamos
  DROP CONSTRAINT IF EXISTS cartera_prestamos_tipo_interes_check,
  ADD CONSTRAINT cartera_prestamos_tipo_interes_check
    CHECK (tipo_interes IN ('fijo', 'mensual', 'anual'));

ALTER TABLE public.cartera_prestamos
  DROP CONSTRAINT IF EXISTS cartera_prestamos_plazo_meses_check,
  ADD CONSTRAINT cartera_prestamos_plazo_meses_check
    CHECK (plazo_meses IS NULL OR (plazo_meses >= 0.01 AND plazo_meses <= 360));

ALTER TABLE public.cartera_prestamos
  DROP CONSTRAINT IF EXISTS cartera_prestamos_plazo_requerido_check,
  ADD CONSTRAINT cartera_prestamos_plazo_requerido_check
    CHECK (tipo_interes = 'fijo' OR plazo_meses IS NOT NULL);

-- Convierte la columna generada `total` en columna bigint normal con trigger BEFORE INSERT/UPDATE,
-- copiando el valor exacto existente de cada préstamo histórico sin recalcularlo ni auditarlo.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cartera_prestamos'
      AND column_name = 'total'
      AND is_generated = 'ALWAYS'
  ) THEN
    ALTER TABLE public.cartera_prestamos DISABLE TRIGGER actividad;
    ALTER TABLE public.cartera_prestamos ADD COLUMN total_almacenado bigint;
    UPDATE public.cartera_prestamos SET total_almacenado = total;
    ALTER TABLE public.cartera_prestamos DROP COLUMN total;
    ALTER TABLE public.cartera_prestamos RENAME COLUMN total_almacenado TO total;
    ALTER TABLE public.cartera_prestamos
      ALTER COLUMN total SET NOT NULL,
      ADD CONSTRAINT cartera_prestamos_total_check CHECK (total >= capital);
    ALTER TABLE public.cartera_prestamos ENABLE TRIGGER actividad;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION cartera_priv.calcular_total_prestamo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  -- En UPDATE solo recalculamos si cambian los términos financieros;
  -- así los préstamos anteriores conservan su total original ante anulaciones o cambios de motivo.
  IF TG_OP = 'UPDATE'
     AND NEW.capital IS NOT DISTINCT FROM OLD.capital
     AND NEW.tasa IS NOT DISTINCT FROM OLD.tasa
     AND NEW.tipo_interes IS NOT DISTINCT FROM OLD.tipo_interes
     AND NEW.plazo_meses IS NOT DISTINCT FROM OLD.plazo_meses THEN
    NEW.total := OLD.total;
    RETURN NEW;
  END IF;

  IF NEW.tasa = 0 OR NEW.capital = 0 THEN
    NEW.total := NEW.capital;
  ELSIF NEW.tipo_interes = 'mensual' THEN
    IF NEW.plazo_meses IS NULL OR NEW.plazo_meses < 0.01 THEN
      RAISE EXCEPTION 'Indica un plazo válido en meses para el interés mensual.';
    END IF;
    NEW.total := NEW.capital + round((NEW.capital::numeric * NEW.tasa * NEW.plazo_meses) / 10000)::bigint;
  ELSIF NEW.tipo_interes = 'anual' THEN
    IF NEW.plazo_meses IS NULL OR NEW.plazo_meses < 0.01 THEN
      RAISE EXCEPTION 'Indica un plazo válido en meses para el interés anual.';
    END IF;
    NEW.total := NEW.capital + round((NEW.capital::numeric * NEW.tasa * NEW.plazo_meses) / 120000)::bigint;
  ELSE
    NEW.total := NEW.capital + round((NEW.capital::numeric * NEW.tasa) / 10000)::bigint;
  END IF;
  RETURN NEW;
END $function$;

REVOKE EXECUTE ON FUNCTION cartera_priv.calcular_total_prestamo() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS calcular_total_prestamo ON public.cartera_prestamos;
CREATE TRIGGER calcular_total_prestamo
  BEFORE INSERT OR UPDATE ON public.cartera_prestamos
  FOR EACH ROW EXECUTE FUNCTION cartera_priv.calcular_total_prestamo();

-- Actualiza cartera_priv.corregir para admitir edición de tipo_interes y plazo_meses.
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
  nuevo_tipo text; nuevo_plazo numeric(6,2);
begin
  select puesto into rol_id from cartera_priv.accesos where usuario=auth.uid() and not bloqueada for share;
  if not found or anular is null then raise exception 'Sin permiso' using errcode='42501'; end if;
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
      domicilio_ubicacion=case when campos ? 'domicilio_ubicacion' then nullif(btrim(coalesce(campos->>'domicilio_ubicacion','')),'') else domicilio_ubicacion end,
      negocio_direccion=case when campos ? 'negocio_direccion' then nullif(btrim(coalesce(campos->>'negocio_direccion','')),'') else negocio_direccion end,
      negocio_detalle=case when campos ? 'negocio_detalle' then nullif(btrim(coalesce(campos->>'negocio_detalle','')),'') else negocio_detalle end,
      negocio_ubicacion=case when campos ? 'negocio_ubicacion' then nullif(btrim(coalesce(campos->>'negocio_ubicacion','')),'') else negocio_ubicacion end,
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
      nuevo_tipo := case when campos ? 'tipo_interes' then campos->>'tipo_interes' else prest.tipo_interes end;
      nuevo_plazo := case when campos ? 'plazo_meses' then nullif(btrim(coalesce(campos->>'plazo_meses','')),'')::numeric(6,2) else prest.plazo_meses end;
      update public.cartera_prestamos set
        capital=(campos->>'capital')::bigint,
        tasa=(campos->>'tasa')::integer,
        tipo_interes=nuevo_tipo,
        plazo_meses=nuevo_plazo,
        inicio=(campos->>'inicio')::date,
        primera=(campos->>'primera')::date,
        numero=(campos->>'numero')::integer,
        plan=campos->>'plan',
        motivo=razon,
        revision=revision+1
      where id=pid returning * into prest;
      if prest.total<otros then raise exception 'El total acordado no puede ser menor que lo cobrado.'; end if;
      if prest.inicio>primera_fecha then raise exception 'La entrega no puede ser posterior al primer pago.'; end if;
    end if;
  end if;
  return registro;
end $function$;
