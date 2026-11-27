-- Inalterabilidad del maestro de bienes (REQ-BIE-001). Contrato 1.1.1.78 y 4.1.1 inc. 15: el inventario se actualiza
-- durante todo el plazo de vigencia y revierte al Estado con la concesión; contrato 24.3.3: los registros se conservan.
-- Un bien no se borra nunca: una baja es un cambio con su motivo (REQ-BIE-009) y una corrección es una versión nueva.
--
-- Cada tabla de registros del esquema lleva los dos triggers, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on bienes.<tabla>
--     for each row execute function bienes.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on bienes.<tabla>
--     for each statement execute function bienes.rechazar_borrado();

create function bienes.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'bienes.% no admite %: el inventario de bienes se conserva', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Un cambio es una versión nueva con autor y fecha (contrato 1.1.1.78); una baja nunca borra el bien';
end;
$$;

comment on function bienes.rechazar_borrado() is
  'Trigger de las tablas de registros de bienes: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';
