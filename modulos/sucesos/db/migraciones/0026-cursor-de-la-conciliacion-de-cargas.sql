-- El cursor de la conciliación de las cargas de evidencia (T1-346; REQ-SUC-010; técnico 8.3.4). La tarea
-- `sucesos.conciliar-cargas-de-evidencia` (`src/aplicacion/conciliacionDeCargasDeEvidencia.ts`) recorre las cargas sin
-- evidencia ni marca por (iniciada_en, id), en lotes. Sin cursor, una carga que queda pendiente (el almacén falla para
-- su clave) o que lanza al conciliarse sigue primera en cada corrida, y si esas llenan el lote las de atrás nunca se
-- miran. El cursor es la última carga que miró la corrida: la siguiente sigue después de ella y, cuando una corrida
-- llega al final sin llenar el lote, vuelve al principio (`carga_id` nulo).
--
-- Es estado técnico de la tarea, no un registro: una sola fila, que se actualiza y no se audita (como el candado de
-- `verificaciones_del_expediente`, 0022). Se compara por la carga (y no por una hora copiada) para no perder los
-- microsegundos de `iniciada_en`. Reversible: borrar la tabla solo hace que la conciliación recorra desde el principio.
-- Como toda tabla del esquema (REQ-SUC-016), lleva `conservar_hasta` y no se borra: la fila se reusa y se conserva sin
-- vencimiento. No sale en la exportación por alcance (no es de ningún suceso ni línea: `filtrosDeSucesos`).

create table cursor_de_la_conciliacion_de_cargas (
  unica boolean primary key default true constraint una_sola_fila check (unica),
  -- Nulo: la próxima corrida empieza por la primera carga. Sin clave foránea a `cargas_de_evidencia`: su chequeo
  -- pediría `for key share` sobre la carga, y mover el cursor a una carga que bloquea la transacción de su evidencia
  -- esperaría a esa transacción, justo lo que la conciliación evita con `skip locked`. Las cargas no se borran (0022);
  -- un id que no está en `cargas_de_evidencia` cuenta como el principio.
  carga_id text,
  conservar_hasta date not null default 'infinity'
);

insert into cursor_de_la_conciliacion_de_cargas (unica, carga_id) values (true, null);

create trigger rechazar_borrado before delete on cursor_de_la_conciliacion_de_cargas
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on cursor_de_la_conciliacion_de_cargas
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on cursor_de_la_conciliacion_de_cargas
  for each row execute function sucesos.conservacion_no_se_acorta();

-- La aplicación (crm_app, ADR 0011; el worker hereda sus privilegios, ADR 0018) lo lee y lo mueve.
select plataforma.otorgar_a_app('cursor_de_la_conciliacion_de_cargas', array['select', 'insert', 'update']);
