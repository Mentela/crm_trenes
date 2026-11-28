-- Estaciones, apeaderos, puertos y patios con sus coordenadas del anexo 2, y desvíos particulares (REQ-RED-012).
--
-- ADR 0009 §1: la estación como punto de la red (ramal, km con su vigencia y nombre) es de `plataforma/red`
-- (`red.estaciones` y `red.km_de_estaciones`); acá van solo sus atributos con el id de `red.estaciones` como
-- referencia, sin una segunda tabla de estaciones. PBCP Urquiza anexo 1, p. 27–28: el tipo de cada punto (estación,
-- apeadero, puerto); técnico 2.1.1.19 y reglamento operativo art. 14 y 310: el patio, con los km de inicio y fin de su
-- límite sobre la vía principal. Anexo 2 de cada línea: la posición de cada estación en grados, minutos y segundos,
-- que se guarda tal como viene junto a su conversión a grados decimales (WGS 84). Técnico 5.5.1 inc. 7 y 8: el desvío
-- particular empalma con un ramal en un km, tiene titular y rige desde su habilitación hasta su baja; los dos actos
-- quedan en `cambios` (recurso `desvio-particular/<id>`, tipos `habilitacion` y `baja`; REQ-RED-033), que se leen
-- por su recurso.
--
-- Conservación: nada se borra ni se pisa; al desvío solo se le pone la baja, una vez (contrato 24.3.3). Sin claves
-- foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`; la existencia de la
-- estación la controla el caso de uso en la misma transacción.

alter table importaciones drop constraint importaciones_listado_check;
alter table importaciones add constraint importaciones_listado_check
  check (listado in ('ramales', 'anexo-iii', 'activos-lineales', 'anexo-2'));

create table puntos_de_la_red (
  id bigint generated always as identity primary key,
  -- El id de `red.estaciones`: un punto tiene un solo juego de atributos.
  estacion_id bigint not null unique,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('estacion', 'apeadero', 'puerto', 'patio')),
  patio_km_inicio numeric(9, 3),
  patio_km_fin numeric(9, 3),
  fuente text not null check (btrim(fuente) <> ''),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  -- Reglamento operativo art. 14: un patio tiene inicio y fin de límite, distintos; los demás puntos no tienen.
  constraint puntos_de_la_red_limites_de_patio check (
    case when tipo = 'patio'
      then patio_km_inicio is not null and patio_km_fin is not null and patio_km_inicio <> patio_km_fin
      else patio_km_inicio is null and patio_km_fin is null
    end
  )
);

comment on table puntos_de_la_red is
  'Atributos de las estaciones, apeaderos, puertos y patios de red.estaciones: tipo y límites del patio (REQ-RED-012)';

create index puntos_de_la_red_por_ramal on puntos_de_la_red (ramal);

create table coordenadas_de_puntos (
  id bigint generated always as identity primary key,
  -- El id de `red.estaciones`: una posición por estación.
  estacion_id bigint not null unique,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  -- Lo que se leyó de la fila (nombre, ramal y coordenadas): con esto se reconoce la misma fila en otra importación.
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  -- Tal como las imprime el anexo 2 y su conversión a grados decimales (WGS 84, seis decimales).
  latitud_original text not null check (btrim(latitud_original) <> ''),
  longitud_original text not null check (btrim(longitud_original) <> ''),
  latitud numeric(8, 6) not null check (latitud between -90 and 90),
  longitud numeric(9, 6) not null check (longitud between -180 and 180),
  importacion_id bigint not null,
  registrado_en timestamptz not null default now(),
  -- Idempotencia (REQ-RED-004): una fila del anexo es una sola por línea, página y fila.
  constraint coordenadas_de_puntos_unica unique (linea, pagina, fila)
);

comment on table coordenadas_de_puntos is
  'Posición de cada estación del anexo 2, original en grados, minutos y segundos y en grados decimales (REQ-RED-012)';

create table desvios_particulares (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- El empalme con la red.
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null,
  titular text not null check (btrim(titular) <> ''),
  descripcion text check (btrim(descripcion) <> ''),
  -- Habilitado desde (inclusive) y su baja (exclusive; `null` mientras está habilitado).
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint desvios_particulares_vigencia check (vigente_hasta > vigente_desde)
);

comment on table desvios_particulares is
  'Desvíos particulares: empalme (ramal y km), titular, habilitación y baja (REQ-RED-012; técnico 5.5.1 inc. 7 y 8)';

create index desvios_particulares_por_empalme on desvios_particulares (ramal, km);
create index desvios_particulares_por_linea on desvios_particulares (linea, vigente_desde);

create trigger rechazar_borrado before delete on puntos_de_la_red
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on puntos_de_la_red
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on puntos_de_la_red
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on coordenadas_de_puntos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on coordenadas_de_puntos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on coordenadas_de_puntos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on desvios_particulares
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on desvios_particulares
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, linea, ramal, km, titular, descripcion, vigente_desde,
    registrado_en on desvios_particulares
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on desvios_particulares
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('puntos_de_la_red', array['select', 'insert']);
select plataforma.otorgar_a_app('coordenadas_de_puntos', array['select', 'insert']);
select plataforma.otorgar_a_app('desvios_particulares', array['select', 'insert', 'update']);
