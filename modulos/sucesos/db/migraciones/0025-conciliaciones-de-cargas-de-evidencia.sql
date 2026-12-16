-- La marca de la conciliación de cada carga de evidencia sin evidencia (T1-334; REQ-SUC-010; técnico 8.3.4; ADR 0015
-- y 0017). La carga registra su intención en `cargas_de_evidencia` (0022, T1-129) antes de subir el archivo al almacén
-- COMPLIANCE, que no se borra: si la base falla después de subir, el archivo queda en el almacén y ninguna evidencia lo
-- nombra. `cargas_de_evidencia` es inalterable (`rechazar_cambio`), así que el resultado de la conciliación va acá, una
-- fila por carga, que escribe la tarea `sucesos.conciliar-cargas-de-evidencia` (`src/aplicacion/
-- conciliacionDeCargasDeEvidencia.ts`) en la misma transacción que la audita:
--   `huerfana`: el archivo está en el almacén y ninguna evidencia lo nombra; guarda la versión y la huella encontradas
--      (sin huella ni versión si el objeto no trae el metadato de `subir`). El archivo queda en el almacén.
--   `fallida`: el archivo no está (la subida no llegó, o hay una marca de borrado encima).
--   `asentada`: la evidencia apareció mientras se conciliaba (su transacción se confirmó).
-- Las tres son finales: una carga tiene a lo sumo una marca y, marcada, ya no admite su evidencia (409 en
-- `registrarEvidencia`). Las cargas sin marca y sin evidencia son las pendientes de conciliar.

-- La marca tiene que ser del suceso de su carga: la clave foránea compuesta necesita esta unicidad.
alter table cargas_de_evidencia add constraint carga_del_suceso unique (id, suceso_id);

create table conciliaciones_de_cargas_de_evidencia (
  -- Una marca por carga: dos corridas no marcan dos veces la misma.
  carga_id text primary key,
  suceso_id text not null references sucesos (id),
  estado text not null constraint estado_conocido check (estado in ('huerfana', 'fallida', 'asentada')),
  motivo text not null,
  version_encontrada text check (btrim(version_encontrada) <> '' and length(version_encontrada) <= 1024),
  huella_encontrada text check (huella_encontrada ~ '^[0-9a-f]{64}$'),
  conciliada_en timestamptz not null,
  -- La de la carga: la marca se conserva tanto como la intención que marca (REQ-SUC-016).
  conservar_hasta date not null,
  constraint marca_de_la_carga foreign key (carga_id, suceso_id) references cargas_de_evidencia (id, suceso_id),
  constraint motivo_del_estado check (
    (estado = 'huerfana' and motivo in ('sin-evidencia', 'otra-huella', 'archivo-sin-huella'))
    or (estado = 'fallida' and motivo = 'archivo-ausente')
    or (estado = 'asentada' and motivo = 'evidencia-registrada')
  ),
  -- Lo que no está en el almacén no tiene versión ni huella.
  constraint fallida_sin_archivo check (
    estado <> 'fallida' or (version_encontrada is null and huella_encontrada is null)
  )
);

create index conciliaciones_de_cargas_de_evidencia_por_suceso on conciliaciones_de_cargas_de_evidencia (suceso_id);

-- Inalterable: solo se extiende su conservación, y no se borra.
create trigger rechazar_borrado before delete on conciliaciones_de_cargas_de_evidencia
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on conciliaciones_de_cargas_de_evidencia
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on conciliaciones_de_cargas_de_evidencia
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on conciliaciones_de_cargas_de_evidencia
  for each row execute function sucesos.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee y agrega; el único UPDATE que pasa es extender la conservación.
select plataforma.otorgar_a_app('conciliaciones_de_cargas_de_evidencia', array['select', 'insert', 'update']);
