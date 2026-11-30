-- Baja del cruce irregular que cierra sucesos y registro de los mensajes que el suscriptor no pudo aplicar
-- (REQ-RED-014; SO-PE-001 V.3.3.4; ADR 0009 §3).
--
-- `bajas_por_cierre_de_cruce` une la baja del PaN con el suceso que la pidió (la referencia del suceso, su número, el
-- acta del escribano y el evento que la trajo). Un suceso da de baja un cruce una sola vez (único por suceso): el
-- suscriptor es idempotente aunque el mismo cierre llegue en otro evento. La baja en sí es la de siempre (cambio de
-- tipo `baja` del PaN, REQ-RED-033).
--
-- `mensajes_rechazados` es el registro de errores de los suscriptores del módulo: un evento que no valida con el
-- esquema propio o que no se puede aplicar (sin cruce, cruce inexistente, de otro ramal o con una baja que la red
-- rechaza) queda acá con su motivo y los errores de cada campo, y el worker sigue. No guarda los datos del evento: los
-- referencia por su id en el outbox. Una persona lo revisa y, si corresponde, da de baja el PaN a mano.

create table bajas_por_cierre_de_cruce (
  id bigint generated always as identity primary key,
  suceso_id text not null check (btrim(suceso_id) <> ''),
  suceso_numero text not null check (btrim(suceso_numero) <> ''),
  acta_de_cierre text,
  cerrado_en timestamptz not null,
  paso_a_nivel_id bigint not null,
  evento_id text not null,
  registrado_en timestamptz not null default now(),
  constraint bajas_por_cierre_de_cruce_un_cierre_por_suceso unique (suceso_id)
);

comment on table bajas_por_cierre_de_cruce is
  'Baja de un PaN por el cierre de un cruce irregular informado por sucesos, con la referencia del suceso (REQ-RED-014)';

create index bajas_por_cierre_de_cruce_por_paso on bajas_por_cierre_de_cruce (paso_a_nivel_id);

create table mensajes_rechazados (
  id bigint generated always as identity primary key,
  suscriptor text not null check (suscriptor ~ '^red-ferroviaria\.[a-z][a-z-]*$'),
  evento_id text not null,
  tipo text not null,
  version integer not null,
  motivo text not null check (motivo in (
    'no-valida', 'version-desconocida', 'sin-cruce', 'cruce-inexistente', 'cruce-de-otro-ramal', 'cruce-en-otro-km',
    'cruce-no-irregular', 'baja-rechazada'
  )),
  errores jsonb not null default '[]'::jsonb check (jsonb_typeof(errores) = 'array'),
  registrado_en timestamptz not null default now(),
  constraint mensajes_rechazados_una_vez unique (suscriptor, evento_id)
);

comment on table mensajes_rechazados is
  'Registro de errores de los suscriptores del módulo: eventos que no validan o no se pueden aplicar (REQ-RED-014)';

create trigger rechazar_borrado before delete on bajas_por_cierre_de_cruce
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on bajas_por_cierre_de_cruce
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on bajas_por_cierre_de_cruce
  for each row execute function red_ferroviaria.proteger_historia('pisar');

create trigger rechazar_borrado before delete on mensajes_rechazados
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on mensajes_rechazados
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on mensajes_rechazados
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca pisa ni borra.
select plataforma.otorgar_a_app('bajas_por_cierre_de_cruce', array['select', 'insert']);
select plataforma.otorgar_a_app('mensajes_rechazados', array['select', 'insert']);
