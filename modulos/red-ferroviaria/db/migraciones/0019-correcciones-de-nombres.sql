-- Los nombres corregidos de las líneas, los ramales y las estaciones (T1-379; REQ-RED-004).
--
-- El nombre es de `plataforma/red`, no guarda versiones y su corrección se audita (`corregirNombre` de `@crm/red`,
-- T1-401). El anexo 2 de cada línea no trae el km: la importación busca la estación por su nombre. Sin saber cómo se
-- llamaba antes, el mismo anexo dejaría de encontrar la estación corregida, y repetir la carga con el nombre viejo la
-- daría de alta otra vez. Acá queda cada corrección para reconocerla; no es una versión: ninguna lectura de la red a
-- una fecha la usa.

create table correcciones_de_nombres (
  id bigint generated always as identity primary key,
  de text not null check (de in ('linea', 'ramal', 'estacion')),
  -- El código de la línea, el id del ramal o el id de `red.estaciones`.
  elemento_id text not null check (btrim(elemento_id) <> ''),
  anterior text not null check (btrim(anterior) <> ''),
  nombre text not null check (btrim(nombre) <> ''),
  motivo text not null check (btrim(motivo) <> ''),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_nombres_cambia check (anterior <> nombre)
);

comment on table correcciones_de_nombres is
  'Nombres corregidos de líneas, ramales y estaciones, para reconocer un elemento por su nombre anterior (REQ-RED-004)';

create index correcciones_de_nombres_por_elemento on correcciones_de_nombres (de, elemento_id);

create trigger rechazar_borrado before delete on correcciones_de_nombres
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_nombres
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_nombres
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('correcciones_de_nombres', array['select', 'insert']);
