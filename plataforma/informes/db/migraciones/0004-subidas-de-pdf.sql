-- La clave de un PDF se anota ANTES de subirlo (T1-666; REQ-PLA-003; contrato 24). El almacén no deja borrar (COMPLIANCE,
-- ADR 0002): si el registro del informe falla después de subir (la auditoría ocupada, la base caída, el proceso cortado),
-- el PDF queda, y hasta acá nada lo nombraba. Lo escribe `emitir` (src/informes.ts):
--
--   1. Una fila por cada PDF que se va a subir, con el id que va a tener el informe, su clave y de qué es. Se confirma
--      sola, sin auditar: con la auditoría ocupada tiene que quedar igual.
--   2. Se sube el PDF a esa clave.
--   3. `emitidos` (0001) registra el informe con el mismo id.
--
-- Lo que se anotó y no se usó: una subida sin informe con su mismo id. Si el documento se emitió en otro intento, el que vale
-- es ese, y este se descartó. Se busca por empresa, línea, plantilla, versión, corte y `documento` (el día, el semestre), y no
-- por la huella: los documentos a la CNRT llevan la hora de emisión, y cada intento da otro PDF.
--
--   select s.*, vale.id as informe_que_vale
--     from informes.subidas_de_pdf s
--     left join informes.emitidos e on e.id = s.id
--     left join (informes.subidas_de_pdf v join informes.emitidos vale on vale.id = v.id)
--       on v.empresa = s.empresa and v.linea is not distinct from s.linea and v.plantilla = s.plantilla
--          and v.version_plantilla = s.version_plantilla and v.corte = s.corte and v.documento is not distinct from s.documento
--    where e.id is null order by s.anotada_en;
--
-- `informe_que_vale` vacío: no se emitió con ese corte y esa versión. Con otro corte es otro documento: no figura acá, y se
-- encuentra en `emitidos`. Si de un mismo documento hay dos informes con datos distintos, salen los dos, uno por fila (en
-- sucesos no pasa: admite uno por período, versión y corte).
-- Una recién anotada puede ser una emisión en curso. Si la subida no llegó, en el almacén no hay nada con esa clave.
--
-- La fila no lleva la huella del PDF, su tamaño ni sus datos: solo lo que hace falta para encontrar el archivo y saber cuál
-- vale (Ley 25.326, art. 4: datos no excesivos para su finalidad). La tabla sale entera en la exportación completa, también en
-- la que no lleva los reservados, y el PDF es determinista: con la huella o el tamaño de uno descartado se podría probar un
-- nombre que se reservó después. Quien necesite esa huella la calcula leyendo el archivo del almacén por su clave.
--
-- Agrega una tabla: no toca ninguna fila existente. Los PDF subidos antes de esta migración no tienen fila acá.

create table subidas_de_pdf (
  -- El id que va a tener el informe. Sin clave foránea, porque se anota antes. No es un número correlativo.
  id text primary key check (id ~ '^inf_[0-9a-f-]{36}$'),
  empresa text not null,
  linea text,
  plantilla text not null check (plantilla ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  version_plantilla integer not null check (version_plantilla > 0),
  corte timestamptz not null,
  -- De qué es, como lo dice el primer renglón del encabezado del PDF (src/documento.ts): «Corresponde a día: …». Nulo si la
  -- plantilla no pone ninguno.
  documento text,
  clave text not null unique check (btrim(clave) <> '' and length(clave) <= 512),
  anotada_en timestamptz not null
);

-- Inalterable, como el informe emitido (arquitectura, «Inalterabilidad»).
create function rechazar_cambio_de_subida() returns trigger
language plpgsql as $$
begin
  raise exception 'informes.subidas_de_pdf es inalterable: % rechazado', tg_op using errcode = 'restrict_violation';
end;
$$;
-- Lista cerrada de permisos (ADR 0011; T1-265): la función solo corre como trigger.
revoke execute on function rechazar_cambio_de_subida() from public;

create trigger subidas_inalterables
  before update or delete on subidas_de_pdf
  for each row execute function rechazar_cambio_de_subida();

create trigger subidas_sin_truncate
  before truncate on subidas_de_pdf
  for each statement execute function rechazar_cambio_de_subida();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('subidas_de_pdf', array['select', 'insert']);
