-- Red ferroviaria: el kilómetro es la fuente de verdad de la ubicación (REQ-PLA-007; arquitectura: "todo se
-- guarda por ramal y km; las coordenadas se derivan"). El eje de cada ramal se guarda en WGS84 (EPSG 4326) y se
-- deriva en POSGAR 07 / Gauss-Krüger faja 5 (EPSG 5347), el marco oficial que pide el técnico 25.2.14.2.
-- Corre con search_path = red, public: las tablas quedan en "red" y PostGIS se resuelve en "public".

create table lineas (
  codigo text primary key check (codigo ~ '^[a-z][a-z0-9-]{0,31}$'),
  nombre text not null check (btrim(nombre) <> '')
);

create table ramales (
  id text primary key check (id ~ '^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$'),
  linea text not null references lineas (codigo),
  nombre text not null check (btrim(nombre) <> ''),
  eje geometry(LineString, 4326) not null check (ST_IsValid(eje) and ST_NPoints(eje) >= 2 and ST_Length(eje) > 0),
  -- Derivado: el cálculo sobre el eje se hace en metros planos del marco oficial.
  eje_posgar geometry(LineString, 5347) generated always as (ST_Transform(eje, 5347)) stored
);

create index ramales_linea on ramales (linea);
create index ramales_eje on ramales using gist (eje);

-- Técnico 25.2.14.2: puntos fijos cada 500 m referidos a POSGAR 07, con la progresiva que les corresponde.
-- Son los puntos de km conocido que calibran el eje: entre dos de ellos el km se interpola linealmente.
-- `fraccion` (0 a 1) es dónde cae el punto sobre el eje; la mantienen los triggers de abajo.
create table puntos_fijos (
  id bigint generated always as identity primary key,
  ramal text not null references ramales (id),
  km numeric(10, 3) not null check (km >= 0),
  ubicacion geometry(Point, 4326) not null,
  fraccion double precision not null default 0 check (fraccion between 0 and 1),
  unique (ramal, km)
);

create index puntos_fijos_fraccion on puntos_fijos (ramal, fraccion);

create function calcular_fraccion() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  select ST_LineLocatePoint(r.eje_posgar, ST_Transform(new.ubicacion, 5347))
    into strict new.fraccion
    from ramales r
   where r.id = new.ramal;
  return new;
end;
$$;

create trigger puntos_fijos_fraccion
  before insert or update of ramal, ubicacion on puntos_fijos
  for each row execute function calcular_fraccion();

-- Si se corrige el eje, se recalibran sus puntos fijos (el trigger de arriba recalcula la fracción).
create function recalibrar_ramal() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  update puntos_fijos set ubicacion = ubicacion where ramal = new.id;
  return null;
end;
$$;

create trigger ramales_recalibrar
  after update of eje on ramales
  for each row when (old.eje is distinct from new.eje) execute function recalibrar_ramal();

-- Las estaciones se guardan solo por km: sus coordenadas se derivan del eje calibrado.
create table estaciones (
  id bigint generated always as identity primary key,
  ramal text not null references ramales (id),
  nombre text not null check (btrim(nombre) <> ''),
  km numeric(10, 3) not null check (km >= 0),
  unique (ramal, nombre)
);

create index estaciones_km on estaciones (ramal, km);
