-- Importación de los listados de ramales del anexo I con su informe de carga (REQ-RED-002 y REQ-RED-004).
--
-- PBCP Belgrano anexo 1, p. 22; PBCP San Martín anexo 1, p. 24; PBCP Urquiza anexo 1, p. 21–22: cada fila del listado
-- es un tramo de un ramal con km desde, km hasta, longitud, número de vías, km-vía y su clasificación en operación o
-- sin operación. Contrato 5.2.7: la información del pliego no se da por exacta, así que cada fila cargada guarda lo que
-- imprime el listado (la longitud, el km-vía, el texto original) junto a lo que vale (la diferencia de progresivas) y
-- sus observaciones. El tramo concesionado de la fila es un registro de `tramos` con origen en el anexo I; el que queda
-- más allá de un límite de la concesión (REQ-RED-007) se guarda acá marcado «fuera de la concesión», sin tramo.
--
-- Idempotencia (REQ-RED-004): una fila de un listado es una sola, por su línea, página y fila (el origen del anexo I):
-- volver a importar el mismo archivo no la duplica. Cada importación queda con la huella del archivo y su informe.
--
-- Conservación: como todo registro de la red, no se borran ni se pisan (contrato 24.3.3).

create table importaciones (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  listado text not null check (listado in ('ramales')),
  archivo text not null check (btrim(archivo) <> ''),
  -- SHA-256 del contenido del archivo, en hexadecimal.
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  vigente_desde date not null,
  informe jsonb not null check (jsonb_typeof(informe) = 'object'),
  actor text not null check (btrim(actor) <> ''),
  registrado_en timestamptz not null default now()
);

comment on table importaciones is 'Cada importación de un listado del pliego con la huella del archivo y su informe (REQ-RED-004)';

create index importaciones_por_huella on importaciones (linea, huella);

create table tramos_del_listado (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  codigo_de_ramal text not null check (btrim(codigo_de_ramal) <> ''),
  entre text check (btrim(entre) <> ''),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  longitud numeric(9, 3) not null,
  longitud_impresa numeric(9, 3) not null check (longitud_impresa >= 0),
  vias smallint check (vias between 1 and 9),
  km_via_impreso numeric(10, 3) check (km_via_impreso >= 0),
  situacion text not null check (situacion in ('en-operacion', 'sin-operacion')),
  alcance text not null check (alcance in ('concesion', 'fuera-de-la-concesion')),
  -- Sin clave foránea a `tramos`: una referencia desde otra tabla haría que el TRUNCATE de `tramos` fallara antes de
  -- llegar al trigger que lo rechaza por inalterable. La existencia del tramo la controla el trigger `tramo_existe`.
  tramo_id bigint,
  archivo text not null check (btrim(archivo) <> ''),
  pagina integer not null check (pagina > 0),
  fila integer not null check (fila > 0),
  texto text not null,
  observaciones text[] not null default '{}',
  importacion_id bigint not null references importaciones (id),
  registrado_en timestamptz not null default now(),
  -- REQ-RED-002: la longitud es la diferencia de progresivas en valor absoluto, y un tramo tiene largo.
  constraint tramos_del_listado_longitud check (longitud = abs(km_hasta - km_desde) and longitud > 0),
  -- Dentro de la concesión hay tramo; fuera, no.
  constraint tramos_del_listado_alcance check ((alcance = 'concesion') = (tramo_id is not null)),
  -- REQ-RED-004: volver a importar no duplica.
  constraint tramos_del_listado_una_por_fila unique (linea, pagina, fila)
);

comment on table tramos_del_listado is
  'Filas cargadas de los listados de ramales del anexo I, con lo impreso, lo calculado y sus observaciones (REQ-RED-002)';

create index tramos_del_listado_por_ramal on tramos_del_listado (ramal);
create index tramos_del_listado_por_tramo on tramos_del_listado (tramo_id);

create function red_ferroviaria.rechazar_fila_sin_tramo() returns trigger
language plpgsql as $$
begin
  if new.tramo_id is not null and not exists (select 1 from red_ferroviaria.tramos where id = new.tramo_id) then
    raise exception using errcode = 'foreign_key_violation', constraint = 'tramos_del_listado_tramo_existe',
      message = format('red_ferroviaria.tramos_del_listado: no hay un tramo %s', new.tramo_id);
  end if;
  return new;
end;
$$;

create trigger tramo_existe before insert on tramos_del_listado
  for each row execute function red_ferroviaria.rechazar_fila_sin_tramo();

create trigger rechazar_borrado before delete on importaciones
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on importaciones
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on importaciones
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on tramos_del_listado
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on tramos_del_listado
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on tramos_del_listado
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca edita ni borra.
select plataforma.otorgar_a_app('importaciones', array['select', 'insert']);
select plataforma.otorgar_a_app('tramos_del_listado', array['select', 'insert']);
