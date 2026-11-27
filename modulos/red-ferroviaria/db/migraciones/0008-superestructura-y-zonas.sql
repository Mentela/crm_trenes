-- Superestructura de los activos lineales como línea de base (REQ-RED-011) y zonas de vía para el registro de
-- inspecciones (REQ-RED-021).
--
-- PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 26; PBCP Urquiza anexo 1, p. 24–25 («Listado de Activos
-- Lineales»); técnico 26.2.6: cada fila del listado es un segmento de la capa `superestructura` (REQ-RED-008) que
-- conserva todos los campos impresos; la fila queda guardada con su texto, como las del anexo III.
--
-- Anexo IV 5.3.1: el registro de inspecciones de vía se lleva por zona. Una zona (la división de la línea, por
-- defecto) tiene límites por ramal y km; un km no está en dos zonas mientras rigen a la vez (exclusión). Cambiar los
-- límites le pone la baja a la versión anterior y crea otra, con el cambio que la respalda (REQ-RED-033). El cierre de
-- la carga de las zonas de una línea a una fecha queda registrado (solo se cierra sin km operativos sin zona).
--
-- Conservación: nada se borra ni se pisa; solo se pone la baja, una vez (contrato 24.3.3). Sin claves foráneas: así su
-- TRUNCATE sigue llegando a `rechazar_borrado()`.

alter table importaciones drop constraint importaciones_listado_check;
alter table importaciones add constraint importaciones_listado_check
  check (listado in ('ramales', 'anexo-iii', 'activos-lineales'));

create table filas_de_activos_lineales (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  -- Lo que se leyó de la fila (ramal, vía, km, longitud impresa y los campos impresos): con esto se reconoce la misma
  -- fila en otra importación.
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  observaciones text[] not null default '{}',
  importacion_id bigint not null,
  registrado_en timestamptz not null default now(),
  -- Idempotencia (REQ-RED-004): una fila del listado es una sola por línea, página y fila.
  constraint filas_de_activos_lineales_unica unique (linea, pagina, fila)
);

comment on table filas_de_activos_lineales is
  'Filas cargadas de los listados de activos lineales del anexo 1 de cada línea (REQ-RED-011)';

alter table segmentos_de_capa add column fila_de_activos_lineales_id bigint;
alter table segmentos_de_capa add constraint segmentos_de_capa_un_origen
  check (fila_del_anexo_iii_id is null or fila_de_activos_lineales_id is null);
comment on column segmentos_de_capa.fila_de_activos_lineales_id is
  'La fila del listado de activos lineales de la que sale el segmento de superestructura (REQ-RED-011)';

drop trigger pisar on segmentos_de_capa;
create trigger pisar before update of id, segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
    fila_del_anexo_iii_id, fila_de_activos_lineales_id, cambio_id, vigente_desde, registrado_en on segmentos_de_capa
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create table zonas (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  codigo text not null check (codigo ~ '^[a-z0-9][a-z0-9-]*$'),
  nombre text not null check (btrim(nombre) <> ''),
  fuente text not null check (btrim(fuente) <> ''),
  registrado_en timestamptz not null default now(),
  constraint zonas_unica unique (linea, codigo)
);

comment on table zonas is 'Zonas de vía de cada línea para el registro de inspecciones (REQ-RED-021; anexo IV 5.3.1)';

create table limites_de_zona (
  id bigint generated always as identity primary key,
  zona_id bigint not null,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  -- El cambio que respalda la versión de los límites: todos los límites de una versión comparten el cambio.
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint limites_de_zona_con_largo check (km_desde <> km_hasta),
  constraint limites_de_zona_vigencia check (vigente_hasta > vigente_desde),
  -- REQ-RED-021: cada km pertenece a una sola zona vigente.
  constraint limites_de_zona_sin_superponer exclude using gist (
    ramal with =,
    numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table limites_de_zona is
  'Límites por ramal y km de cada versión de una zona de vía, con su vigencia y su cambio (REQ-RED-021)';

create index limites_de_zona_por_zona on limites_de_zona (zona_id, vigente_desde);

create table cierres_de_zonas (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  fecha date not null,
  -- Cuántas zonas y cuántos km operativos cubría la carga al cerrarla.
  zonas integer not null check (zonas >= 0),
  km_operativos numeric(10, 3) not null check (km_operativos >= 0),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table cierres_de_zonas is
  'Cierres de la carga de las zonas de una línea a una fecha, sin km operativos sin zona (REQ-RED-021)';

create trigger rechazar_borrado before delete on filas_de_activos_lineales
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on filas_de_activos_lineales
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on filas_de_activos_lineales
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on zonas
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on zonas
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on zonas
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on limites_de_zona
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on limites_de_zona
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, zona_id, linea, ramal, km_desde, km_hasta, cambio_id, vigente_desde,
    registrado_en on limites_de_zona
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on limites_de_zona
  for each row execute function red_ferroviaria.proteger_historia('baja');

create trigger rechazar_borrado before delete on cierres_de_zonas
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on cierres_de_zonas
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on cierres_de_zonas
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('filas_de_activos_lineales', array['select', 'insert']);
select plataforma.otorgar_a_app('zonas', array['select', 'insert']);
select plataforma.otorgar_a_app('limites_de_zona', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('cierres_de_zonas', array['select', 'insert']);
