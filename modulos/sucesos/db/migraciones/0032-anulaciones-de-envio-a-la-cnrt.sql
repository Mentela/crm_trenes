-- Anulación de un envío a la CNRT mal registrado o rebotado (T1-452; REQ-SUC-014 y REQ-SUC-018; técnico 8.4.1; contrato 24;
-- anexo IV 5.5). Reglas en `src/dominio/remisionALaCnrt.ts`; caso de uso `anularEnvioALaCnrt` en
-- `src/aplicacion/documentosALaCnrt.ts`.
--
-- - `anulaciones_de_envio_a_la_cnrt` (inalterable, se agrega): quién anuló el envío, cuándo y por qué. Una sola por envío y
--   sin vuelta atrás: el envío queda, y si estaba bien se registra otro. `validacion_id` es la decisión que tenía el envío y
--   que vio quien anuló: así una anulación y una validación simultáneas no entran las dos sin saberlo.
-- - Un envío anulado no se valida. La anulación y la validación toman la fila del envío, así que la regla vale también para
--   quien escriba sin el candado del período que usan los casos de uso.
-- - `alertas_de_remision` suma `anulacion_id`: la última anulación del período que se quedó sin envío. Una alerta por
--   estado y anulación: sin eso, la que ya se había dado antes del envío no se repetiría.
--
-- Ley 25.326: el motivo, texto libre, y quién anuló van marcados `reservado`, como la constancia y quién registró el envío.

create table anulaciones_de_envio_a_la_cnrt (
  id text primary key check (id ~ '^ane_[0-9a-f-]{36}$'),
  envio_id text not null references envios_a_la_cnrt (id),
  validacion_id text references validaciones_de_envio_a_la_cnrt (id),
  -- Las del envío: la exportación del módulo filtra la tabla por el alcance.
  empresa_id text not null check (empresa_id <> ''),
  linea text not null,
  motivo text not null check (btrim(motivo) <> ''),
  anulado_por text not null check (btrim(anulado_por) <> ''),
  anulado_en timestamptz not null,
  conservar_hasta date not null,
  constraint una_anulacion_por_envio unique (envio_id)
);

comment on column anulaciones_de_envio_a_la_cnrt.motivo is
  'reservado: texto libre de quien anuló, puede nombrar a una persona (Ley 25.326).';
comment on column anulaciones_de_envio_a_la_cnrt.anulado_por is 'reservado: quién anuló el envío (Ley 25.326, art. 4).';

create trigger rechazar_borrado before delete on anulaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on anulaciones_de_envio_a_la_cnrt
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on anulaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on anulaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.rechazar_cambio();
select plataforma.otorgar_a_app('sucesos.anulaciones_de_envio_a_la_cnrt'::regclass, array['select', 'insert', 'update']);

create function sucesos.anulacion_del_envio_que_se_vio() returns trigger
language plpgsql as $$
begin
  perform 1 from sucesos.envios_a_la_cnrt e
    where e.id = new.envio_id and e.empresa_id = new.empresa_id and e.linea = new.linea for update;
  if not found then
    raise exception 'sucesos.%: la anulación lleva la empresa y la línea de su envío', tg_table_name
      using errcode = 'check_violation';
  end if;
  -- Con la fila tomada, esta lectura ve la decisión que se haya confirmado mientras tanto.
  if new.validacion_id is distinct from (
    select v.id from sucesos.validaciones_de_envio_a_la_cnrt v where v.envio_id = new.envio_id
  ) then
    raise exception 'sucesos.%: la anulación nombra la decisión que tiene el envío', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create function sucesos.validacion_de_envio_sin_anular() returns trigger
language plpgsql as $$
begin
  perform 1 from sucesos.envios_a_la_cnrt e where e.id = new.envio_id for update;
  if exists (select 1 from sucesos.anulaciones_de_envio_a_la_cnrt a where a.envio_id = new.envio_id) then
    raise exception 'sucesos.%: el envío está anulado y no se valida', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function sucesos.anulacion_del_envio_que_se_vio() from public;
revoke execute on function sucesos.validacion_de_envio_sin_anular() from public;

create trigger anulacion_del_envio_que_se_vio before insert on anulaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.anulacion_del_envio_que_se_vio();
create trigger validacion_de_envio_sin_anular before insert on validaciones_de_envio_a_la_cnrt
  for each row execute function sucesos.validacion_de_envio_sin_anular();

alter table alertas_de_remision
  add column anulacion_id text references anulaciones_de_envio_a_la_cnrt (id),
  drop constraint una_alerta_de_remision,
  add constraint una_alerta_de_remision
    unique nulls not distinct (empresa_id, linea, tipo, periodo, estado, anulacion_id);
