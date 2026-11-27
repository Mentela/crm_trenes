-- Inalterabilidad de los registros de la red ferroviaria. Todo registro se conserva durante la concesión y 10 años
-- más (contrato 24.3.3), y cada infracción se juzga con el estado de la red del día en que ocurrió (anexo IV 5): un
-- registro no se borra. Una corrección o una baja es una versión nueva o un cambio auditado, nunca un DELETE.
--
-- Cada tabla de registros del esquema (tramos y las que sumen las tareas siguientes) lleva los dos triggers, así la
-- base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on red_ferroviaria.<tabla>
--     for each row execute function red_ferroviaria.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on red_ferroviaria.<tabla>
--     for each statement execute function red_ferroviaria.rechazar_borrado();

create function red_ferroviaria.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'red_ferroviaria.% no admite %: los registros de la red se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se conservan durante la concesión y 10 años más (contrato 24.3.3): poné la baja o creá otra versión';
end;
$$;

comment on function red_ferroviaria.rechazar_borrado() is
  'Trigger de las tablas de registros de la red ferroviaria: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';

-- Una versión de un registro de la red no se pisa: solo se le pone la baja (`vigente_hasta`), una vez. Se usa con
-- `before update of <columnas que no son la baja>` (argumento 'pisar') y `before update of vigente_hasta` ('baja').
create function red_ferroviaria.proteger_historia() returns trigger
language plpgsql as $$
begin
  if tg_argv[0] = 'baja' then
    if old.vigente_hasta is not null then
      raise exception using errcode = 'restrict_violation',
        message = format('red_ferroviaria.%s: la versión ya tiene su baja (%s) y no se mueve', tg_table_name,
                         old.vigente_hasta);
    end if;
    return new;
  end if;
  raise exception using errcode = 'restrict_violation',
    message = format('red_ferroviaria.%s: una versión no se pisa; un cambio crea una versión nueva', tg_table_name);
end;
$$;

comment on function red_ferroviaria.proteger_historia() is
  'Trigger de las tablas versionadas de la red ferroviaria: solo deja poner la baja, una vez.';
