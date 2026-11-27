-- Inalterabilidad de los antecedentes ambientales (REQ-AMB-021). Contrato 24.3.3: la línea de base con sus fotos, el
-- SGAS, las licencias, las inspecciones, los incidentes, los pasivos, los reportes y las auditorías se conservan durante
-- toda la concesión y no menos de 10 años desde su terminación: un registro no se borra. Una corrección es un cambio
-- auditado o un registro nuevo, nunca un DELETE.
--
-- Cada tabla de registros del esquema lleva los dos triggers, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on ambiente.<tabla>
--     for each row execute function ambiente.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on ambiente.<tabla>
--     for each statement execute function ambiente.rechazar_borrado();
--
-- y su columna `conservar_hasta` (fin de la concesión más 10 años, `dominio/conservacion.ts`).

create function ambiente.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'ambiente.% no admite %: los antecedentes ambientales se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se conservan durante la concesión y 10 años más (contrato 24.3.3): corregí con un cambio auditado';
end;
$$;

comment on function ambiente.rechazar_borrado() is
  'Trigger de las tablas de registros ambientales: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';
