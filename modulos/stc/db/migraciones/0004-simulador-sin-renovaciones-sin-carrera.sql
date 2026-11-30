-- Contrato 7.7.2: el simulador no lleva licencia ni contrato (REQ-STC-002, T1-121). Los triggers de la migración 0003
-- lo cuidaban leyendo sin bloquear, y dos transacciones a la vez los salteaban: una pasaba el sistema a simulador sin
-- ver la renovación que la otra estaba cargando, y la otra cargaba la renovación sin ver el cambio a simulador (la
-- clave foránea solo toma FOR KEY SHARE, que no choca con un UPDATE que no toca la clave).
--
-- Ahora la renovación toma FOR SHARE sobre su sistema, que sí choca con el UPDATE del tipo:
-- - si el cambio a simulador va primero, la carga espera a que termine y, en READ COMMITTED, relee la fila ya
--   cambiada y se rechaza;
-- - si la carga va primero, el cambio a simulador espera a que termine, y `stc.simulador_sin_renovaciones()` (cada
--   consulta de una función volátil toma una foto nueva en READ COMMITTED) ya ve la renovación y lo rechaza.
-- La aplicación trabaja en READ COMMITTED (`enTransaccion`); además bloquea el sistema FOR UPDATE en sus casos de uso.

create or replace function stc.renovacion_de_sistema_real() returns trigger
language plpgsql as $$
declare
  tipo_del_sistema text;
begin
  if tg_op = 'UPDATE' and new.sistema_id is distinct from old.sistema_id then
    raise exception 'stc.renovaciones: una renovación no se pasa a otro sistema' using errcode = 'insufficient_privilege';
  end if;
  select s.tipo into tipo_del_sistema from stc.sistemas_conectados s where s.id = new.sistema_id for share;
  if tipo_del_sistema = 'simulador' then
    raise exception 'stc.renovaciones: el simulador no lleva licencia ni contrato' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
