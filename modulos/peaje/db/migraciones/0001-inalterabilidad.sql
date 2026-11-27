-- Inalterabilidad de los registros de peaje. Contrato 24.3.3: los registros se conservan durante la concesión y 10 años
-- más; y el peaje máximo, en particular, cambia solo con un registro nuevo (REQ-PEA-001: no se puede borrar ni editar
-- un valor ya registrado). Una corrección es un registro nuevo, nunca un DELETE.
--
-- Cada tabla de registros del esquema engancha la función para DELETE y TRUNCATE, y también para UPDATE si el registro
-- no admite cambios, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on peaje.<tabla>
--     for each row execute function peaje.rechazar_cambio();
--   create trigger rechazar_truncate before truncate on peaje.<tabla>
--     for each statement execute function peaje.rechazar_cambio();

create function peaje.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'peaje.% no admite %: los registros de peaje se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Un valor nuevo es un registro nuevo con su vigencia, su causa y su acto (contrato 24.3.3)';
end;
$$;

comment on function peaje.rechazar_cambio() is
  'Trigger de las tablas de registros de peaje: rechaza DELETE y UPDATE (por fila) y TRUNCATE (por sentencia).';
