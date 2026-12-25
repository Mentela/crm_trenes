-- La causa de una anulación, a la vista de la CNRT, y una validación más tras un rechazo (T1-474; REQ-SUC-014 y REQ-SUC-018;
-- contrato 7.6.5.1 y 24; técnico 8.4.1; anexo IV 5.5). Reglas en `src/dominio/remisionALaCnrt.ts`; casos de uso
-- `anularEnvioALaCnrt` y `validarEnvioALaCnrt` en `src/aplicacion/documentosALaCnrt.ts`.
--
-- - `anulaciones_de_envio_a_la_cnrt.causa`: por qué dejó de valer el envío, de una lista cerrada, sin nada de quien lo
--   escribió. Obligatoria desde acá. Las anulaciones anteriores quedan sin causa: no se sabe cuál fue y no se inventa. Por
--   eso la exige un trigger al agregar y no un `not null`, ni un `check` que impediría extender la conservación de esas filas.
-- - `validaciones_de_envio_a_la_cnrt.rechazo_anterior_id`: con un rechazo en el período, solo se decide sobre un envío
--   registrado después de anular el rechazado, y la decisión nombra ese rechazo. Una sola por rechazo (la unicidad), y el
--   segundo rechazo ya tiene uno anterior, así que no habilita otra. El rechazo queda. Tampoco decide quien registró el
--   envío rechazado: aprobaría en el de otra persona la hora que declaró en el suyo.

alter table anulaciones_de_envio_a_la_cnrt
  add column causa text constraint causa_de_la_anulacion
    check (causa in ('rebotado', 'cargado_por_error', 'documento_equivocado', 'otra'));

alter table validaciones_de_envio_a_la_cnrt
  add column rechazo_anterior_id text references validaciones_de_envio_a_la_cnrt (id),
  add constraint una_validacion_mas_por_rechazo unique (rechazo_anterior_id);

create function sucesos.anulacion_con_causa() returns trigger
language plpgsql as $$
begin
  if new.causa is null then
    raise exception 'sucesos.%: la anulación de un envío lleva su causa', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create function sucesos.una_validacion_mas_tras_un_rechazo() returns trigger
language plpgsql as $$
declare
  envio sucesos.envios_a_la_cnrt%rowtype;
begin
  select * into envio from sucesos.envios_a_la_cnrt e where e.id = new.envio_id;
  -- Todos los envíos del período, en orden: dos decisiones a la vez, aunque sean sobre envíos distintos, van de a una.
  perform 1 from sucesos.envios_a_la_cnrt e
    where e.empresa_id = envio.empresa_id and e.linea = envio.linea and e.tipo = envio.tipo and e.periodo = envio.periodo
    order by e.id for update;
  if new.rechazo_anterior_id is distinct from (
    select v.id
      from sucesos.validaciones_de_envio_a_la_cnrt v
      join sucesos.envios_a_la_cnrt e on e.id = v.envio_id
     where e.empresa_id = envio.empresa_id and e.linea = envio.linea and e.tipo = envio.tipo and e.periodo = envio.periodo
       and v.decision = 'rechazada' and v.rechazo_anterior_id is null and v.envio_id <> new.envio_id
     order by v.decidida_en, v.id limit 1
  ) then
    raise exception 'sucesos.%: con un rechazo en el período, la decisión nombra ese rechazo', tg_table_name
      using errcode = 'check_violation';
  end if;
  if new.rechazo_anterior_id is not null and not exists (
    select 1
      from sucesos.validaciones_de_envio_a_la_cnrt v
      join sucesos.anulaciones_de_envio_a_la_cnrt a on a.envio_id = v.envio_id
     where v.id = new.rechazo_anterior_id and a.anulado_en <= envio.registrado_en
  ) then
    raise exception 'sucesos.%: tras un rechazo se valida un envío registrado después de anular el rechazado', tg_table_name
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1
      from sucesos.validaciones_de_envio_a_la_cnrt v
      join sucesos.envios_a_la_cnrt e on e.id = v.envio_id
     where v.id = new.rechazo_anterior_id and e.registrado_por = new.decidida_por
  ) then
    raise exception 'sucesos.%: tras un rechazo no decide quien registró el envío rechazado', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function sucesos.anulacion_con_causa() from public;
revoke execute on function sucesos.una_validacion_mas_tras_un_rechazo() from public;

create trigger anulacion_con_causa before insert on anulaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.anulacion_con_causa();
-- Corre antes que `validacion_de_envio_sin_anular` (van por nombre), que toma solo la fila del envío: el orden de los
-- candados es siempre el mismo.
create trigger una_validacion_mas_tras_un_rechazo before insert on validaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.una_validacion_mas_tras_un_rechazo();
