-- Inventario de obras de arte (REQ-RED-017) con su calificación fechada (REQ-RED-018), y los otros activos de la
-- infraestructura ubicados por ramal y km con la taxonomía del técnico 26.1.1 (REQ-RED-019).
--
-- PBCP Belgrano anexo 1, p. 57–88; San Martín anexo 1, p. 28–33; Urquiza anexo 1, p. 30–38: cada OdA con su ramal,
-- km, tipo, tablero, longitud o luz, material, provincia, estado por componente con los códigos del anexo y su
-- significado, y observaciones (una fila por línea, página y fila del anexo, REQ-RED-004). REQ-RED-007: la OdA más
-- allá de un límite de la concesión se carga marcada `fuera-de-la-concesion`. Técnico 27.9.1: la calificación (bueno,
-- regular o malo) es un hecho con fecha, origen e inspector: solo se agrega, y la del inventario inicial es una sola por
-- OdA (no se pisa). Técnico 26.1.1: cada activo, con su clase, ramal y km (puntual) o km desde y hasta (lineal), y
-- opcionalmente vinculado a otro elemento de la red.
--
-- «Sin dato» es la columna en `null`, con el texto que imprimió el anexo en `sin_dato`. Sin claves foráneas, como el
-- resto del esquema: así su TRUNCATE sigue llegando a `rechazar_borrado()`. Conservación: nada se borra ni se pisa
-- (contrato 24.3.3).

alter table importaciones drop constraint importaciones_listado_check;
alter table importaciones add constraint importaciones_listado_check
  check (listado in ('ramales', 'anexo-iii', 'activos-lineales', 'anexo-2', 'pasos-a-nivel', 'obras-de-arte'));

create table obras_de_arte (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null,
  tipo text check (tipo in ('puente-metalico', 'puente-de-hormigon', 'alcantarilla', 'viaducto', 'tunel',
                            'puente-a-desnivel')),
  -- Anexo IV 5.3.1.1: × 1,5 sobre las OdA de tablero abierto. `null` es «sin dato» o una clase sin tablero.
  tablero text check (tablero in ('abierto', 'cerrado')),
  longitud_m numeric(9, 3) check (longitud_m > 0),
  luz_m numeric(9, 3) check (luz_m > 0),
  material text check (btrim(material) <> ''),
  -- ISO 3166-2:AR.
  provincia text check (provincia ~ '^AR-[A-Z]$'),
  -- Componente → { texto, codigos: [{ codigo, significado }] }; el componente sin dato no está.
  estados jsonb not null default '{}' check (jsonb_typeof(estados) = 'object'),
  observaciones text,
  alcance text not null check (alcance in ('concesion', 'fuera-de-la-concesion')),
  sin_dato jsonb not null default '{}' check (jsonb_typeof(sin_dato) = 'object'),
  vigente_desde date not null,
  -- El origen: la fila del anexo, con su texto y lo que se leyó (con esto se reconoce la misma fila en otra carga).
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  importacion_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint obras_de_arte_unica unique (linea, pagina, fila)
);

comment on table obras_de_arte is
  'Obras de arte del anexo 1 de cada línea: ramal, km, tipo, tablero, longitud o luz, material y estados (REQ-RED-017)';

create index obras_de_arte_por_ramal on obras_de_arte (ramal, km);

create table calificaciones_de_obras_de_arte (
  id bigint generated always as identity primary key,
  obra_de_arte_id bigint not null,
  calificacion text not null check (calificacion in ('bueno', 'regular', 'malo')),
  -- El valor como vino («MB» se toma como «bueno» y se conserva).
  valor_original text not null check (btrim(valor_original) <> ''),
  fecha date not null,
  origen text not null check (origen in ('inventario-inicial', 'inspeccion')),
  inspector text check (btrim(inspector) <> ''),
  observaciones text,
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  -- La inspección tiene inspector; el inventario inicial es el anexo del pliego.
  constraint calificaciones_de_obras_de_arte_inspector check (origen = 'inventario-inicial' or inspector is not null)
);

comment on table calificaciones_de_obras_de_arte is
  'Calificación bueno, regular o malo de cada OdA, con fecha, origen e inspector (REQ-RED-018; técnico 27.9.1)';

create index calificaciones_de_obras_de_arte_por_obra on calificaciones_de_obras_de_arte (obra_de_arte_id, fecha);
-- REQ-RED-018: la calificación del inventario inicial es una sola por OdA y no se pisa.
create unique index calificaciones_de_obras_de_arte_inventario_inicial
  on calificaciones_de_obras_de_arte (obra_de_arte_id) where origen = 'inventario-inicial';

create table activos (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Técnico 26.1.1; las OdA y los PaN tienen su inventario propio.
  clase text not null check (clase in ('aparato-de-via', 'terraplen', 'paso-elevado', 'barrera-automatica', 'senal',
                                       'enclavamiento', 'telecomunicaciones', 'energia', 'drenaje',
                                       'instalacion-de-apoyo')),
  -- Puntual: `km`. Lineal: `km_desde` < `km_hasta`.
  km numeric(9, 3),
  km_desde numeric(9, 3),
  km_hasta numeric(9, 3),
  descripcion text not null check (btrim(descripcion) <> ''),
  fuente text not null check (btrim(fuente) <> ''),
  vinculo_tipo text check (vinculo_tipo in ('activo', 'paso-a-nivel', 'obra-de-arte', 'punto')),
  vinculo_id bigint,
  vigente_desde date not null,
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  constraint activos_ubicacion check (
    (km is not null and km_desde is null and km_hasta is null)
    or (km is null and km_desde is not null and km_hasta is not null and km_desde < km_hasta)
  ),
  constraint activos_vinculo check ((vinculo_tipo is null) = (vinculo_id is null))
);

comment on table activos is
  'Otros activos de la infraestructura por clase del técnico 26.1.1, ramal y km o km desde y hasta (REQ-RED-019)';

create index activos_por_ramal on activos (ramal, coalesce(km, km_desde));

create trigger rechazar_borrado before delete on obras_de_arte
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on obras_de_arte
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on obras_de_arte
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on calificaciones_de_obras_de_arte
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on calificaciones_de_obras_de_arte
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on calificaciones_de_obras_de_arte
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on activos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on activos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on activos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni pisa.
select plataforma.otorgar_a_app('obras_de_arte', array['select', 'insert']);
select plataforma.otorgar_a_app('calificaciones_de_obras_de_arte', array['select', 'insert']);
select plataforma.otorgar_a_app('activos', array['select', 'insert']);
