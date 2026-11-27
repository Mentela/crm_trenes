-- Límites de la concesión (REQ-RED-007) y jurisdicción de cada km de la red (REQ-RED-020).
--
-- PBCP Urquiza anexo 1, p. 22, 28, 33, 34 y 45; PBCP Belgrano anexo 1, mapa; circular 5, C62: cada límite es un punto
-- ramal + km con su tipo (fin de concesión, empalme con otra red, frontera) y su fuente, y ningún tramo concesionado
-- lo cruza (puede terminar en él). La regla vive en el dominio y además acá, en un trigger sobre las dos tablas que
-- toma un candado por ramal: dos altas en paralelo (un tramo y un límite del mismo ramal) no la pueden saltear.
--
-- PBCP de cada línea, anexo 1 y anexo 2; SO-PE-001 V.1.2 y V.2.3: la jurisdicción (provincia con su código ISO
-- 3166-2:AR y, si están, departamento y municipio) se carga por segmentos ramal + km desde + km hasta. Dos segmentos
-- del mismo ramal no comparten km mientras rigen a la vez (exclusión): cada km cae en una sola provincia. Los km
-- concesionados sin segmento se listan como huecos (la carga es por partes, no se pueden rechazar).
--
-- Conservación: como todo registro de la red, no se borran ni se pisan; solo se les pone la baja, una vez (contrato
-- 24.3.3). La línea y el ramal son de `plataforma/red`: se guardan como texto, sin clave foránea a otro esquema.

create table limites (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null,
  tipo text not null check (tipo in ('fin-de-concesion', 'empalme', 'frontera')),
  fuente text not null check (btrim(fuente) <> ''),
  descripcion text check (btrim(descripcion) <> ''),
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint limites_vigencia check (vigente_hasta > vigente_desde),
  -- Un mismo punto no tiene dos límites a la vez.
  constraint limites_sin_repetir exclude using gist (
    ramal with =,
    km with =,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table limites is 'Límites de la concesión: ramal + km con su tipo y su fuente (REQ-RED-007)';

create index limites_por_ramal on limites (ramal, km);

create table jurisdicciones (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  provincia text not null check (provincia ~ '^AR-[A-Z]$'),
  departamento text check (btrim(departamento) <> ''),
  municipio text check (btrim(municipio) <> ''),
  fuente text not null check (btrim(fuente) <> ''),
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint jurisdicciones_con_largo check (km_desde <> km_hasta),
  constraint jurisdicciones_vigencia check (vigente_hasta > vigente_desde),
  constraint jurisdicciones_sin_superponer exclude using gist (
    ramal with =,
    numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table jurisdicciones is
  'Provincia (y departamento y municipio, si están) de cada segmento ramal + km de la red (REQ-RED-020)';

-- REQ-RED-007: ningún tramo concesionado cruza un límite. Se dispara al insertar un tramo (alta o versión nueva de un
-- cambio de progresivas) o un límite; poner la baja solo achica la vigencia y no puede crear un cruce.
create function red_ferroviaria.rechazar_tramo_que_cruza_limite() returns trigger
language plpgsql as $$
declare
  cruce record;
begin
  -- Un candado por ramal hasta el fin de la transacción: la otra alta espera y después ve lo que esta confirmó.
  perform pg_advisory_xact_lock(hashtextextended('red_ferroviaria.limites/' || new.ramal, 0));
  if tg_table_name = 'tramos' then
    select l.id, l.km, t.id as tramo into cruce
      from (select new.id, new.ramal, new.km_desde, new.km_hasta, new.vigente_desde, new.vigente_hasta) t
      join red_ferroviaria.limites l on l.ramal = t.ramal
     where l.km > least(t.km_desde, t.km_hasta) and l.km < greatest(t.km_desde, t.km_hasta)
       and daterange(l.vigente_desde, l.vigente_hasta) && daterange(t.vigente_desde, t.vigente_hasta)
     limit 1;
  else
    select new.id, new.km, t.id as tramo into cruce
      from red_ferroviaria.tramos t
     where t.ramal = new.ramal
       and new.km > least(t.km_desde, t.km_hasta) and new.km < greatest(t.km_desde, t.km_hasta)
       and daterange(new.vigente_desde, new.vigente_hasta) && daterange(t.vigente_desde, t.vigente_hasta)
     limit 1;
  end if;
  if found then
    raise exception using errcode = 'check_violation', constraint = 'tramo_cruza_limite',
      message = format('red_ferroviaria: el tramo %s del ramal %s cruza el límite de la concesión del km %s',
                       cruce.tramo, new.ramal, cruce.km);
  end if;
  return new;
end;
$$;

create trigger cruza_limite before insert on tramos
  for each row execute function red_ferroviaria.rechazar_tramo_que_cruza_limite();
create trigger cruza_limite before insert on limites
  for each row execute function red_ferroviaria.rechazar_tramo_que_cruza_limite();

create trigger rechazar_borrado before delete on limites
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on limites
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, linea, ramal, km, tipo, fuente, descripcion, vigente_desde, registrado_en
    on limites
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on limites
  for each row execute function red_ferroviaria.proteger_historia('baja');

create trigger rechazar_borrado before delete on jurisdicciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on jurisdicciones
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, linea, ramal, km_desde, km_hasta, provincia, departamento, municipio, fuente,
    vigente_desde, registrado_en on jurisdicciones
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on jurisdicciones
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('limites', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('jurisdicciones', array['select', 'insert', 'update']);
