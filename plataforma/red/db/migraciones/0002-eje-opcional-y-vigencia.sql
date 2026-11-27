-- Eje opcional y vigencia de la calibración y de las estaciones (ADR 0009 §1; REQ-RED-024 y REQ-RED-033).
-- Un ramal se da de alta sin georreferenciar y el eje llega después. El eje, los puntos fijos y el km de cada
-- estación guardan desde cuándo rigen (`vigente_desde`) y su baja (`vigente_hasta`, exclusiva) y nunca se pisan: un
-- cambio cierra la versión que regía y crea otra (contrato 1.1.1.78: el inventario se actualiza durante todo el plazo;
-- anexo IV 5: cada infracción se juzga con el estado de la red del día en que ocurre). Lo que ya hubiera cargado en
-- las tablas de la 0001 se copia con vigencia desde `-infinity` (rige desde siempre).

-- Para que dos versiones de lo mismo no se superpongan en el tiempo (restricción de exclusión con igualdad de texto
-- y número). Es una extensión de confianza de PostgreSQL: no hace falta superusuario.
create extension if not exists btree_gist with schema public;

-- Nombres claros para un ramal inexistente en lugar del error genérico de la clave foránea.
create function exigir_ramal() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  perform 1 from red.ramales where id = new.ramal;
  if not found then
    raise foreign_key_violation using message = format('El ramal %s no existe', new.ramal);
  end if;
  return new;
end;
$$;

-- La historia de la red no se borra ni se pisa: a una versión solo se le pone la baja, una vez. Se usa con
-- `before update of <columnas que no son la baja>` (argumento 'pisar'), `before update of vigente_hasta` ('baja') y
-- `before delete`.
create function proteger_historia() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'restrict_violation',
      message = format('red.%s guarda la historia de la red: una versión no se borra, se le pone la baja', tg_table_name);
  end if;
  if tg_argv[0] = 'baja' then
    if old.vigente_hasta is not null then
      raise exception using errcode = 'restrict_violation',
        message = format('red.%s: la versión ya tiene su baja (%s) y no se mueve', tg_table_name, old.vigente_hasta);
    end if;
    return new;
  end if;
  raise exception using errcode = 'restrict_violation',
    message = format('red.%s: una versión no se pisa; un cambio crea una versión nueva', tg_table_name);
end;
$$;

-- Eje de cada ramal, por versiones. Se guarda en WGS84 y en POSGAR 07 faja 5 (EPSG 5347), plano y métrico, donde se
-- miden las posiciones sobre el eje. La salida de coordenadas usa la faja que corresponda (faja_posgar07).
create table ejes (
  id bigint generated always as identity primary key,
  ramal text not null references ramales (id),
  -- En el sentido en que se recorre la geometría (no necesariamente el de las progresivas).
  eje public.geometry(LineString, 4326) not null check (public.st_isvalid(eje) and public.st_length(eje) > 0),
  eje_posgar public.geometry(LineString, 5347) generated always as (public.st_transform(eje, 5347)) stored,
  vigente_desde date not null,
  vigente_hasta date,
  constraint ejes_vigencia check (vigente_hasta > vigente_desde),
  constraint ejes_sin_superponer exclude using gist (ramal with =, daterange(vigente_desde, vigente_hasta) with &&)
);

insert into ejes (ramal, eje, vigente_desde) select id, eje, '-infinity' from ramales;

drop trigger recalibrar_ramal on ramales;
drop function recalibrar_ramal();
alter table ramales drop column eje_posgar, drop column eje;

create trigger exigir_ramal before insert on ejes for each row execute function exigir_ramal();
create trigger pisar before update of id, ramal, eje, vigente_desde on ejes
  for each row execute function proteger_historia('pisar');
create trigger baja before update of vigente_hasta on ejes for each row execute function proteger_historia('baja');
create trigger borrar before delete on ejes for each row execute function proteger_historia();

-- Técnico 25.2.14.2: puntos fijos de km conocido referidos a POSGAR 07, por versiones. Un punto fijo ya no guarda
-- su posición sobre el eje: depende de qué versión del eje rija (ver `calibracion`).
drop trigger fraccion_del_punto_fijo on puntos_fijos;
drop function fraccion_del_punto_fijo();
drop index puntos_fijos_por_fraccion;
alter table puntos_fijos drop constraint puntos_fijos_pkey;
alter table puntos_fijos drop column fraccion;
alter table puntos_fijos add column id bigint generated always as identity primary key;
alter table puntos_fijos add column vigente_desde date not null default '-infinity';
alter table puntos_fijos alter column vigente_desde drop default;
alter table puntos_fijos add column vigente_hasta date;
alter table puntos_fijos add constraint puntos_fijos_vigencia check (vigente_hasta > vigente_desde);
alter table puntos_fijos add constraint puntos_fijos_sin_superponer
  exclude using gist (ramal with =, km with =, daterange(vigente_desde, vigente_hasta) with &&);
create index puntos_fijos_por_km on puntos_fijos (ramal, km);

create trigger exigir_ramal before insert on puntos_fijos for each row execute function exigir_ramal();
create trigger pisar before update of id, ramal, km, ubicacion, vigente_desde on puntos_fijos
  for each row execute function proteger_historia('pisar');
create trigger baja before update of vigente_hasta on puntos_fijos
  for each row execute function proteger_historia('baja');
create trigger borrar before delete on puntos_fijos for each row execute function proteger_historia();

-- Calibración: dónde cae cada punto fijo sobre cada versión del eje con la que comparte vigencia, como fracción de
-- su longitud (0 al inicio, 1 al final). La mantiene la base al cargar un eje o un punto fijo, así cargar el eje
-- después de los puntos fijos recalibra sin tocar ningún km guardado. Entre dos puntos fijos el km se interpola
-- linealmente sobre la longitud del eje (src/calibracion.ts).
create table calibracion (
  eje bigint not null references ejes (id),
  punto_fijo bigint not null references puntos_fijos (id),
  fraccion double precision not null,
  primary key (eje, punto_fijo)
);

create index calibracion_por_fraccion on calibracion (eje, fraccion);
create index calibracion_por_punto_fijo on calibracion (punto_fijo);

insert into calibracion (eje, punto_fijo, fraccion)
select e.id, p.id, public.st_linelocatepoint(e.eje_posgar, public.st_transform(p.ubicacion, 5347))
  from ejes e
  join puntos_fijos p on p.ramal = e.ramal;

create function calibrar_eje() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  insert into red.calibracion (eje, punto_fijo, fraccion)
  select new.id, p.id, public.st_linelocatepoint(new.eje_posgar, public.st_transform(p.ubicacion, 5347))
    from red.puntos_fijos p
   where p.ramal = new.ramal
     and daterange(p.vigente_desde, p.vigente_hasta) && daterange(new.vigente_desde, new.vigente_hasta);
  return null;
end;
$$;

create trigger calibrar_eje after insert on ejes for each row execute function calibrar_eje();

create function calibrar_punto_fijo() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  insert into red.calibracion (eje, punto_fijo, fraccion)
  select e.id, new.id, public.st_linelocatepoint(e.eje_posgar, public.st_transform(new.ubicacion, 5347))
    from red.ejes e
   where e.ramal = new.ramal
     and daterange(e.vigente_desde, e.vigente_hasta) && daterange(new.vigente_desde, new.vigente_hasta);
  return null;
end;
$$;

create trigger calibrar_punto_fijo after insert on puntos_fijos for each row execute function calibrar_punto_fijo();

-- Estaciones como punto de la red: `estaciones` es la identidad (ramal y nombre), a la que referencian los atributos
-- que guarda `modulos/red-ferroviaria` (ADR 0009 §1); su km va por versiones en `km_de_estaciones`.
alter table estaciones add constraint estaciones_id_ramal unique (id, ramal);

create table km_de_estaciones (
  id bigint generated always as identity primary key,
  estacion bigint not null,
  -- Repetido de la estación para filtrar por (ramal, km) con índice, como todo lo ubicado en la red.
  ramal text not null,
  km numeric(9, 3) not null,
  vigente_desde date not null,
  vigente_hasta date,
  constraint km_de_estaciones_vigencia check (vigente_hasta > vigente_desde),
  constraint km_de_estaciones_de_su_ramal foreign key (estacion, ramal) references estaciones (id, ramal),
  constraint km_de_estaciones_sin_superponer
    exclude using gist (estacion with =, daterange(vigente_desde, vigente_hasta) with &&)
);

create index km_de_estaciones_por_km on km_de_estaciones (ramal, km);

insert into km_de_estaciones (estacion, ramal, km, vigente_desde) select id, ramal, km, '-infinity' from estaciones;

drop index estaciones_por_km;
alter table estaciones drop column km;

create trigger pisar before update of id, estacion, ramal, km, vigente_desde on km_de_estaciones
  for each row execute function proteger_historia('pisar');
create trigger baja before update of vigente_hasta on km_de_estaciones
  for each row execute function proteger_historia('baja');
create trigger borrar before delete on km_de_estaciones for each row execute function proteger_historia();

-- Técnico 25.2.14.2: Gauss-Krüger POSGAR 07 en fajas de 3° de ancho, con meridianos centrales de 72° O (faja 1,
-- EPSG 5343) a 54° O (faja 7, EPSG 5349). La faja es la del meridiano central más cercano; en el límite, la del
-- este; fuera del país, la faja extrema. Es la misma regla que `fajaPosgar07` de src/geometria.ts.
create function faja_posgar07(lon double precision) returns integer
language sql
immutable strict parallel safe
as $$ select least(7, greatest(1, floor((lon + 76.5) / 3)))::integer $$;
