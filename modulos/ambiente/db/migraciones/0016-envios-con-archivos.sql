-- Lo que se va a subir se anota ANTES de subirlo (T1-665; REQ-PLA-003; Ley 25.326, art. 9). El almacén no deja borrar
-- (COMPLIANCE, ADR 0002): si el alta falla después de subir (la auditoría ocupada, la base caída, el proceso cortado), el
-- archivo queda, y hasta acá nada lo nombraba. Además, el teléfono manda lo cargado sin conexión otra vez con la misma
-- `Idempotency-Key`, y cada intento subía otra copia. Lo escribe `src/aplicacion/envios.ts`:
--
--   1. `envios_con_archivos`: un pedido que trae archivos, con el id que va a tener lo que crea. Con clave de idempotencia,
--      uno solo por empresa, persona y clave: el reintento encuentra el mismo envío, con el mismo id y las mismas claves.
--   2. `cargas_de_archivos`: cada archivo de ese envío, con su id y su clave en el almacén, su tamaño y su huella.
--   3. Las dos se confirman antes de subir, en una transacción que no audita: con la auditoría ocupada tienen que quedar igual.
--
-- Lo que se anotó y no se usó: una carga sin la fila que tendría que tener su mismo id (`fotos_linea_base`). La consulta está
-- en SPEC.md, «Envíos con archivos».
--
-- Agrega dos tablas: no toca ninguna fila existente. Los archivos subidos antes de esta migración no tienen carga.

create table envios_con_archivos (
  id text primary key check (id ~ '^env_[0-9a-f-]{36}$'),
  -- Qué alta es (`punto-linea-base`). Sin catálogo acá: los demás flujos del módulo suman la suya.
  operacion text not null check (operacion ~ '^[a-z][a-z-]*$' and length(operacion) <= 60),
  -- El id de lo que se crea, elegido antes: por él se sabe si el envío ya se guardó. Sin clave foránea, porque se anota antes.
  registro_id text not null unique check (registro_id ~ '^[a-z]{3}_[0-9a-f-]{36}$'),
  -- SHA-256 de la `Idempotency-Key` del pedido, si vino. La clave no se guarda: es un UUID al azar que queda en el teléfono.
  huella_de_la_clave text check (huella_de_la_clave ~ '^[0-9a-f]{64}$'),
  -- HMAC de los datos y de la huella de cada archivo, con la clave: la misma clave con otra cosa se rechaza. Incluye la
  -- descripción, que es texto libre; sin la clave no se puede probar qué decía, y por eso no hace falta reservarla (Ley 25.326).
  sello_del_contenido text check (sello_del_contenido ~ '^[0-9a-f]{64}$'),
  empresa_id text not null check (btrim(empresa_id) <> ''),
  enviado_por text not null check (btrim(enviado_por) <> ''),
  anotado_en timestamptz not null default now(),
  -- La de los registros del módulo (REQ-AMB-021, contrato 24.3.3).
  conservar_hasta date not null,
  -- Por empresa y por persona: la clave de otra no se cruza con esta ni deja saber que existe. Sin clave no hay tope.
  constraint un_envio_por_clave unique (empresa_id, enviado_por, huella_de_la_clave),
  constraint clave_con_su_sello check ((huella_de_la_clave is null) = (sello_del_contenido is null)),
  constraint envio_de_la_empresa unique (id, empresa_id)
);

create table cargas_de_archivos (
  -- El id que va a tener la fila que use el archivo (`fot_…`).
  id text primary key check (id ~ '^[a-z]{3}_[0-9a-f-]{36}$'),
  envio_id text not null,
  empresa_id text not null,
  orden integer not null check (orden >= 1),
  clave text not null unique check (btrim(clave) <> '' and length(clave) <= 512),
  tipo text not null check (btrim(tipo) <> '' and length(tipo) <= 100),
  tamano bigint not null check (tamano > 0),
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  conservar_hasta date not null,
  constraint una_carga_por_lugar unique (envio_id, orden),
  constraint carga_del_envio foreign key (envio_id, empresa_id) references envios_con_archivos (id, empresa_id)
);

create index cargas_de_archivos_por_empresa on cargas_de_archivos (empresa_id);

create trigger rechazar_borrado before delete on envios_con_archivos
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on envios_con_archivos
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on envios_con_archivos
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on cargas_de_archivos
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on cargas_de_archivos
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on cargas_de_archivos
  for each row execute function ambiente.rechazar_modificacion();

-- ADR 0011: la aplicación lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('envios_con_archivos', array['select', 'insert']);
select plataforma.otorgar_a_app('cargas_de_archivos', array['select', 'insert']);
