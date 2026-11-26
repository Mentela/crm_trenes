-- Red ferroviaria como plataforma de ubicación (REQ-PLA-007; técnico 25.2.14.2; anexo III).
-- El kilómetro es la fuente de verdad: todo se guarda por ramal y km, y las coordenadas se derivan del eje del
-- ramal calibrado con puntos fijos de km conocido. El eje se guarda en WGS84 y en POSGAR 07 (Gauss-Krüger faja 5,
-- EPSG 5347), el marco oficial que pide el técnico 25.2.14.2. La carga de la red real es de la etapa 1.

-- PostGIS va en `public`: el migrador corre con search_path en `red`, y la extensión no tiene que quedar ahí.
create extension if not exists postgis with schema public;

create table lineas (
  codigo text primary key check (codigo ~ '^[a-z0-9][a-z0-9-]*$'),
  nombre text not null unique
);

create table ramales (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]*$'),
  linea text not null references lineas (codigo),
  nombre text not null,
  -- Eje en WGS84, en el sentido en que se recorre la geometría (no necesariamente el de las progresivas).
  eje public.geometry(LineString, 4326) not null check (public.st_isvalid(eje) and public.st_length(eje) > 0),
  -- Técnico 25.2.14.2: coordenadas en POSGAR 07 / Gauss-Krüger. Derivada: nunca se escribe a mano.
  eje_posgar public.geometry(LineString, 5347) generated always as (public.st_transform(eje, 5347)) stored,
  unique (linea, nombre)
);

-- Técnico 25.2.14.2: puntos fijos de km conocido referidos a POSGAR 07. Calibran el eje: entre dos puntos fijos el
-- km se interpola linealmente sobre la longitud del eje. `fraccion` es la posición del punto sobre el eje (0 al
-- inicio, 1 al final) y la mantiene la base, también cuando cambia el eje.
create table puntos_fijos (
  ramal text not null references ramales (id),
  km numeric(9, 3) not null,
  ubicacion public.geometry(Point, 4326) not null,
  fraccion double precision not null,
  primary key (ramal, km)
);

create index puntos_fijos_por_fraccion on puntos_fijos (ramal, fraccion);

create function fraccion_del_punto_fijo() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  select public.st_linelocatepoint(r.eje_posgar, public.st_transform(new.ubicacion, 5347))
    into new.fraccion
    from red.ramales r
   where r.id = new.ramal;
  -- Sin esto, un ramal inexistente fallaría como «fraccion nula» antes de llegar a la clave foránea.
  if not found then
    raise foreign_key_violation using message = format('El ramal %s no existe', new.ramal);
  end if;
  return new;
end;
$$;

create trigger fraccion_del_punto_fijo
  before insert or update of ramal, ubicacion, fraccion on puntos_fijos
  for each row execute function fraccion_del_punto_fijo();

-- Si cambia el eje, cambia dónde cae cada punto fijo sobre él: se recalibra en la misma transacción.
create function recalibrar_ramal() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  update red.puntos_fijos
     set fraccion = public.st_linelocatepoint(new.eje_posgar, public.st_transform(ubicacion, 5347))
   where ramal = new.id;
  return null;
end;
$$;

create trigger recalibrar_ramal
  after update of eje on ramales
  for each row execute function recalibrar_ramal();

-- Las estaciones se guardan solo por km: sus coordenadas se derivan del eje calibrado.
create table estaciones (
  id bigint generated always as identity primary key,
  ramal text not null references ramales (id),
  nombre text not null,
  km numeric(9, 3) not null,
  unique (ramal, nombre)
);

create index estaciones_por_km on estaciones (ramal, km);
