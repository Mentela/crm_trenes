-- Inalterabilidad de los registros de sucesos. Todo registro se conserva durante la concesión y 10 años más
-- (contrato 24.3.3; técnico 8.4.1.1) y la información de accidentes e incidentes la puede pedir la JST sin omisiones
-- (contrato 7.6.5.2): un registro no se borra. Una corrección es otra fila o un cambio auditado, nunca un DELETE.
--
-- Cada tabla de registros del esquema (suceso, relojes, avisos, comunicaciones: T1-21 y siguientes) lleva los dos
-- triggers, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on sucesos.<tabla>
--     for each row execute function sucesos.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on sucesos.<tabla>
--     for each statement execute function sucesos.rechazar_borrado();
--
-- La fecha de conservación (fin de la concesión + 10 años, configurable) la agrega la migración de cada tabla que la
-- pide (REQ-SUC-016, T1-21).

create function sucesos.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'sucesos.% no admite %: los registros de sucesos se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se conservan durante la concesión y 10 años más (contrato 24.3.3): corregí con un cambio auditado';
end;
$$;

comment on function sucesos.rechazar_borrado() is
  'Trigger de las tablas de registros de sucesos: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';
