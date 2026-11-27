-- Capas de atributos de la vía por segmento (REQ-RED-008) y clase de vía recibida, actual y exigida (REQ-RED-009),
-- con la importación de las tablas del anexo III del técnico.
--
-- Técnico anexo III (≈427 filas en Belgrano, ≈104 en San Martín, ≈125 en Urquiza, con cortes propios); PBCP de cada
-- línea, anexo 1; técnico 25.3.7.9: cada atributo (clase, velocidad, carga por eje, superestructura, intervención,
-- régimen) es una capa de segmentos ramal + km desde + km hasta con su propia partición. Dos segmentos de la misma capa
-- no comparten km de la misma vía mientras rigen a la vez (exclusión). En doble vía la ascendente y la descendente son
-- segmentos distintos; la vía única ocupa las dos (`rango_de_via`: [1,3) la única, [1,2) la ascendente y [2,3) la
-- descendente, que se superponen con `&&` cuando comparten vía).
--
-- Contrato 9.6.7 y técnico anexo III: la clase exigida de un segmento es la de la columna del anexo III de su línea y
-- no se cambia sin un acto de la AC. Lo controla el dominio y además la base: una versión nueva de un segmento de clase
-- con otra exigida exige que su cambio tenga acto.
--
-- Cada segmento es una versión: todas las de un segmento comparten `segmento_id` (el id de la primera) y cada una
-- apunta al cambio que la respalda (REQ-RED-033: acto o fundamento, autor, vigencia; el de la importación es la fila
-- del anexo III). Conservación: no se borran ni se pisan; solo se les pone la baja, una vez (contrato 24.3.3). Sin clave
-- foránea a `cambios` ni a `importaciones`: así su TRUNCATE sigue llegando a `rechazar_borrado()`.

alter table importaciones drop constraint importaciones_listado_check;
alter table importaciones add constraint importaciones_listado_check check (listado in ('ramales', 'anexo-iii'));

create table filas_del_anexo_iii (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  -- Lo que se leyó de la fila (ramal, vía, km, longitud impresa y los valores de cada capa): con esto se reconoce la
  -- misma fila en otra importación.
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  observaciones text[] not null default '{}',
  importacion_id bigint not null,
  registrado_en timestamptz not null default now(),
  -- Idempotencia (REQ-RED-004): una fila del anexo es una sola por línea, página y fila.
  constraint filas_del_anexo_iii_unica unique (linea, pagina, fila)
);

comment on table filas_del_anexo_iii is 'Filas cargadas de las tablas de clase de vía del anexo III (REQ-RED-008 y REQ-RED-009)';

create table segmentos_de_capa (
  id bigint generated always as identity primary key,
  -- El segmento del que es versión: el id de la primera (la base lo completa en la primera).
  segmento_id bigint not null,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  capa text not null check (capa in ('clase', 'velocidad', 'carga-por-eje', 'superestructura', 'intervencion',
    'regimen')),
  via text not null default 'unica' check (via in ('unica', 'ascendente', 'descendente')),
  rango_de_via int4range not null generated always as (
    case via when 'ascendente' then int4range(1, 2) when 'descendente' then int4range(2, 3) else int4range(1, 3) end
  ) stored,
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  valor jsonb not null check (jsonb_typeof(valor) = 'object'),
  -- La fila del anexo III de la que sale; `null` si lo cargó un acto o un relevamiento.
  fila_del_anexo_iii_id bigint,
  cambio_id bigint not null,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint segmentos_de_capa_con_largo check (km_desde <> km_hasta),
  constraint segmentos_de_capa_vigencia check (vigente_hasta > vigente_desde),
  -- La clase de vía es I, II, III o IV, o no está (REQ-RED-009).
  constraint segmentos_de_capa_clase check (
    capa <> 'clase' or coalesce(
      (valor ->> 'recibida' is null or valor ->> 'recibida' in ('I', 'II', 'III', 'IV'))
      and (valor ->> 'actual' is null or valor ->> 'actual' in ('I', 'II', 'III', 'IV'))
      and (valor ->> 'exigida' is null or valor ->> 'exigida' in ('I', 'II', 'III', 'IV')), false)
  ),
  constraint segmentos_de_capa_sin_superponer exclude using gist (
    ramal with =,
    capa with =,
    rango_de_via with &&,
    numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table segmentos_de_capa is
  'Capas de atributos de la vía por segmento ramal + km, con su vigencia y el cambio que la respalda (REQ-RED-008)';

create index segmentos_de_capa_por_segmento on segmentos_de_capa (segmento_id, vigente_desde);

-- La primera versión de un segmento es su propio segmento. Desde la segunda, si la clase exigida cambia, el cambio que
-- la respalda tiene que tener acto (contrato 9.6.7: la exigida solo la cambia un acto de la AC).
create function red_ferroviaria.version_de_segmento() returns trigger
language plpgsql as $$
declare
  exigida_anterior text;
begin
  new.segmento_id := coalesce(new.segmento_id, new.id);
  if new.segmento_id <> new.id and new.capa = 'clase' then
    select s.valor ->> 'exigida' into exigida_anterior
      from red_ferroviaria.segmentos_de_capa s
     where s.segmento_id = new.segmento_id and s.id <> new.id
     order by s.vigente_desde desc, s.id desc
     limit 1;
    if exigida_anterior is distinct from new.valor ->> 'exigida' and not exists (
      select 1 from red_ferroviaria.cambios c where c.id = new.cambio_id and c.acto is not null
    ) then
      raise exception using errcode = 'check_violation', constraint = 'clase_exigida_sin_acto',
        message = format('red_ferroviaria: la clase exigida del segmento %s no cambia sin un acto de la AC',
                         new.segmento_id);
    end if;
  end if;
  return new;
end;
$$;

create trigger version_de_segmento before insert on segmentos_de_capa
  for each row execute function red_ferroviaria.version_de_segmento();

create trigger rechazar_borrado before delete on filas_del_anexo_iii
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on filas_del_anexo_iii
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on filas_del_anexo_iii
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on segmentos_de_capa
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on segmentos_de_capa
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
    fila_del_anexo_iii_id, cambio_id, vigente_desde, registrado_en on segmentos_de_capa
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on segmentos_de_capa
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('filas_del_anexo_iii', array['select', 'insert']);
select plataforma.otorgar_a_app('segmentos_de_capa', array['select', 'insert', 'update']);
