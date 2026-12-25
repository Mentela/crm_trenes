-- Las huellas que la auditoría compromete sin mostrarlas (T1-501; REQ-PLA-003; contrato 7.6.4.2 y 24.3.3; Ley 25.326,
-- art. 4; técnico 9.2.6). La cadena de auditoría no se puede corregir y sale entera en la exportación final, también
-- sin los reservados: con la huella de un archivo entregado con esos datos se puede probar un nombre y ver si da la
-- misma. Las huellas se guardan acá con una sal al azar, y el registro auditado lleva el id de la fila y el SHA-256
-- de la sal más las huellas. El formato está en `src/dominio/compromisoDeHuellas.ts`; la escribe
-- `src/aplicacion/huellasDeLaAuditoria.ts`, en la misma transacción que la auditoría.
--
-- Toda la tabla es reservada: la exportación final sin los reservados no la lleva. Es inalterable, y su conservación
-- solo se extiende. Nace vacía: los registros de auditoría que ya llevan las huellas en claro son inalterables y no
-- se tocan.

create table huellas_de_la_auditoria (
  id text primary key check (id ~ '^hau_[0-9a-f-]{36}$'),
  -- El `recurso` del registro de auditoría que nombra esta fila.
  recurso text not null check (btrim(recurso) <> ''),
  -- Distinta por registro: la misma sal en dos filas dejaría comparar sus huellas.
  sal text not null constraint una_sal_por_registro unique check (sal ~ '^[0-9a-f]{64}$'),
  -- Nombre → SHA-256 en hexadecimal. `strict`: sin él, `jsonpath` abre una lista y mira adentro, y la acepta.
  huellas jsonb not null check (
    jsonb_typeof(huellas) = 'object' and huellas <> '{}'
    and not jsonb_path_exists(huellas, 'strict $.* ? (@.type() != "string" || !(@ like_regex "^[0-9a-f]{64}$"))')),
  conservar_hasta date not null,
  registrado_por text not null check (btrim(registrado_por) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table huellas_de_la_auditoria is
  'reservado: con estas huellas se puede confirmar un dato personal probando valores (Ley 25.326). La auditoría lleva el id de la fila y un compromiso con la sal.';
comment on column huellas_de_la_auditoria.sal is
  '32 bytes al azar en hexadecimal. Con ella el compromiso se comprueba; sin ella, no se puede probar un valor.';
comment on column huellas_de_la_auditoria.huellas is
  'El SHA-256 de cada archivo entregado, por su nombre; en el registro semestral, el de sus datos.';

create trigger rechazar_borrado before delete on huellas_de_la_auditoria
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on huellas_de_la_auditoria
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on huellas_de_la_auditoria
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on huellas_de_la_auditoria
  for each row execute function sucesos.rechazar_cambio();
-- La aplicación agrega. Lee solo porque la exportación del expediente con los reservados recorre todas las tablas del
-- esquema: de esta no saca ninguna fila (`filtrosDeSucesos`).
select plataforma.otorgar_a_app('sucesos.huellas_de_la_auditoria'::regclass, array['select', 'insert']);
