-- Inalterabilidad de los registros del STC. Contrato 24.3.3: todo registro se conserva durante la concesión y no menos
-- de 10 años desde su terminación: un registro no se borra. Una corrección es un cambio auditado o un registro nuevo,
-- nunca un DELETE.
--
-- Cada tabla de registros del esquema lleva los dos triggers, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on stc.<tabla>
--     for each row execute function stc.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on stc.<tabla>
--     for each statement execute function stc.rechazar_borrado();
--
-- y su columna `conservar_hasta` (fin de la concesión más 10 años, `dominio/conservacion.ts`).

create function stc.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'stc.% no admite %: los registros del STC se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se conservan durante la concesión y 10 años más (contrato 24.3.3): corregí con un cambio auditado';
end;
$$;

comment on function stc.rechazar_borrado() is
  'Trigger de las tablas de registros del STC: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';

-- La empresa de un registro no cambia nunca (contrato 7.2.10.2): se rechaza aunque el código lo intentara.
create function stc.empresa_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id then
    raise exception 'stc.%: la empresa de un registro no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Un registro que es constancia de algo que pasó (un aviso emitido) no se modifica.
create function stc.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'stc.% no admite %: es la constancia de un hecho', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;
