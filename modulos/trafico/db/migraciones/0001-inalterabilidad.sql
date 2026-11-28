-- Inalterabilidad de los registros de tráfico. Técnico 9.2.5: los registros electrónicos del sistema de tráfico se
-- conservan durante todo el plazo de vigencia; y la decisión del sistema y su comunicación a la AC (REQ-TRA-002) son
-- antecedentes ante la autoridad: un registro no se borra. Una corrección es un cambio auditado o un registro nuevo,
-- nunca un DELETE.
--
-- Cada tabla de registros del esquema lleva los dos triggers, así la base es la última línea de defensa y no el código:
--
--   create trigger rechazar_borrado before delete on trafico.<tabla>
--     for each row execute function trafico.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on trafico.<tabla>
--     for each statement execute function trafico.rechazar_borrado();

create function trafico.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'trafico.% no admite %: los registros de tráfico se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Se conservan durante todo el plazo (técnico 9.2.5): corregí con un cambio auditado';
end;
$$;

comment on function trafico.rechazar_borrado() is
  'Trigger de las tablas de registros de tráfico: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';

-- La empresa de un registro no cambia nunca (contrato 7.2.10.2): se rechaza aunque el código lo intentara.
create function trafico.empresa_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id then
    raise exception 'trafico.%: la empresa de un registro no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Constancias y avisos son evidencia: una vez guardados, no se modifican.
create function trafico.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'trafico.% no admite %: es evidencia', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;
