-- Inalterabilidad de los registros de exportación. Contrato 24.3.3: los registros se conservan durante la concesión y
-- 10 años más; y un pedido de exportación completa (técnico 9.2.6) es la constancia de quién pidió y quién aprobó la
-- entrega de todos los datos de la concesión: no se borra. Un pedido que no sigue termina en un estado final
-- (`rechazado`, `fallido` o `vencido`), nunca con un DELETE.
--
-- Cada tabla del esquema engancha la función para DELETE y TRUNCATE, así la base es la última línea de defensa y no el
-- código:
--
--   create trigger rechazar_borrado before delete on exportacion.<tabla>
--     for each row execute function exportacion.rechazar_borrado();
--   create trigger rechazar_truncate before truncate on exportacion.<tabla>
--     for each statement execute function exportacion.rechazar_borrado();

create function exportacion.rechazar_borrado() returns trigger
language plpgsql as $$
begin
  raise exception 'exportacion.% no admite %: los pedidos de exportación se conservan', tg_table_name, tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Un pedido que no sigue termina rechazado, fallido o vencido (contrato 24.3.3)';
end;
$$;

comment on function exportacion.rechazar_borrado() is
  'Trigger de las tablas de exportación: rechaza DELETE (por fila) y TRUNCATE (por sentencia).';
