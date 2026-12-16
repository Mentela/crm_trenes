-- Informes emitidos cuya emisión ya quedó auditada y publicada por el módulo, uno por informe (T1-144; REQ-SUC-034).
-- `emitirConRegistro` (`src/aplicacion/informes.ts`) inserta la fila en la misma transacción que audita y publica, y
-- solo audita y publica si la insertó. Con el @crm/informes de antes de T1-143, que registra el informe en su propia
-- transacción, una emisión cuya auditoría o publicación falló queda sin fila: la reemisión del mismo corte (que
-- devuelve el informe ya emitido, `nuevo: false`) la encuentra sin fila y audita y publica entonces, una sola vez.
--
-- Los informes emitidos antes de esta migración no tienen fila: si se reemiten con el mismo corte y contenido, su
-- emisión se audita y publica otra vez (una sola). No se completan desde la auditoría porque es de otro esquema.

create table informes_registrados (
  informe_id text primary key check (btrim(informe_id) <> '' and length(informe_id) <= 100),
  -- La empresa y la línea del informe: la exportación del módulo filtra la tabla por el alcance, como un registro de
  -- la línea. La línea es null en un informe de toda la empresa.
  empresa_id text not null check (btrim(empresa_id) <> ''),
  linea text,
  registrado_en timestamptz not null default now(),
  -- Como el resto del esquema (REQ-SUC-016): la del módulo al registrar la emisión.
  conservar_hasta date not null
);

-- Inalterable: no se borra ni cambia.
create trigger rechazar_borrado before delete on informes_registrados
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on informes_registrados
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on informes_registrados
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on informes_registrados
  for each row execute function sucesos.rechazar_cambio();

select plataforma.otorgar_a_app('informes_registrados', array['select', 'insert']);
