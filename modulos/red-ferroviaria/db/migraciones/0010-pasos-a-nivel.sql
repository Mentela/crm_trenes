-- Inventario de pasos a nivel (REQ-RED-013), con la protección, la zona urbana y las señales P.1 y P.3 versionadas.
--
-- PBCP Belgrano anexo 1, p. 25 y ss.; PBCP San Martín anexo 1, p. 35–77; PBCP Urquiza anexo 1, p. 40–53: cada PaN
-- con su ramal, km, denominación, provincia y tipo, que no cambian (una fila por línea, página y fila del anexo,
-- REQ-RED-004). Anexo IV 5.3.3: las multas de un PaN dependen de su protección y las de barreras automáticas solo rigen
-- en zona urbana; técnico 27.10.4: el ferrocarril coloca las señales P.1 y P.3. Por eso esos cuatro atributos son
-- versiones con su vigencia y el cambio que las respalda (REQ-RED-033): el régimen de multa de un día es el de la
-- versión que regía ese día.
--
-- «Sin dato» es la columna en `null`, con el texto que imprimió el anexo en `sin_dato` (campo → texto; vacío si no
-- imprimió nada). Sin claves foráneas, como el resto del esquema: así su TRUNCATE sigue llegando a
-- `rechazar_borrado()`. Conservación: nada se borra ni se pisa; a una versión solo se le pone la baja (contrato
-- 24.3.3).

alter table importaciones drop constraint importaciones_listado_check;
alter table importaciones add constraint importaciones_listado_check
  check (listado in ('ramales', 'anexo-iii', 'activos-lineales', 'anexo-2', 'pasos-a-nivel'));

create table pasos_a_nivel (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null,
  denominacion text check (btrim(denominacion) <> ''),
  -- ISO 3166-2:AR.
  provincia text check (provincia ~ '^AR-[A-Z]$'),
  tipo text check (tipo in ('vehicular', 'peatonal')),
  caracter text check (caracter in ('publico', 'particular')),
  sin_dato jsonb not null default '{}' check (jsonb_typeof(sin_dato) = 'object'),
  -- El origen: la fila del anexo, con su texto y lo que se leyó (con esto se reconoce la misma fila en otra carga).
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  importacion_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint pasos_a_nivel_unica unique (linea, pagina, fila)
);

comment on table pasos_a_nivel is
  'Pasos a nivel del anexo 1 de cada línea: ramal, km, denominación, provincia, tipo y carácter (REQ-RED-013)';

create index pasos_a_nivel_por_ramal on pasos_a_nivel (ramal, km);

create table atributos_de_pasos_a_nivel (
  id bigint generated always as identity primary key,
  paso_a_nivel_id bigint not null,
  proteccion text check (proteccion in ('senalizacion-pasiva', 'barrera-manual', 'barrera-automatica', 'fonoluminosa')),
  zona_urbana boolean,
  senal_p1 boolean,
  senal_p3 boolean,
  sin_dato jsonb not null default '{}' check (jsonb_typeof(sin_dato) = 'object'),
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint atributos_de_pasos_a_nivel_vigencia check (vigente_hasta > vigente_desde),
  -- Una sola versión de los atributos de un PaN rige cada día.
  constraint atributos_de_pasos_a_nivel_sin_superponer exclude using gist (
    paso_a_nivel_id with =,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table atributos_de_pasos_a_nivel is
  'Protección, zona urbana y señales P.1 y P.3 de cada PaN, versionadas con su cambio (REQ-RED-013; anexo IV 5.3.3)';

create trigger rechazar_borrado before delete on pasos_a_nivel
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on pasos_a_nivel
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on atributos_de_pasos_a_nivel
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on atributos_de_pasos_a_nivel
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, paso_a_nivel_id, proteccion, zona_urbana, senal_p1, senal_p3, sin_dato,
    cambio_id, vigente_desde, registrado_en on atributos_de_pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on atributos_de_pasos_a_nivel
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('pasos_a_nivel', array['select', 'insert']);
select plataforma.otorgar_a_app('atributos_de_pasos_a_nivel', array['select', 'insert', 'update']);
