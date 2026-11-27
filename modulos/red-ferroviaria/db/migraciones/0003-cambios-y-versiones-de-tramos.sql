-- Cambios de la red con su vigencia y versiones de un tramo (REQ-RED-003 y REQ-RED-033).
--
-- Contrato 1.1.1.78 y 4.1.1 inc. 15: la red se actualiza durante toda la concesión; anexo IV 5: cada infracción se
-- juzga con la red del día en que ocurrió. Todo cambio de un tramo, segmento o elemento queda en `cambios` con su
-- fecha de vigencia, el acto que lo ordena (con su fecha) o su fundamento, el autor y la marca de retroactivo (rige
-- desde antes del día en que se registró: entonces exige fundamento). La versión nueva que crea apunta a su cambio.
-- Las tareas siguientes del módulo (situación, responsables, capas) registran sus cambios en esta misma tabla.
--
-- Técnico 24.1.3: las progresivas son referenciales y la AC puede cambiarlas. Un cambio de progresivas no pisa el
-- tramo: le pone la baja a la versión vigente y crea otra con los km nuevos. Todas las versiones de un tramo comparten
-- `tramo_id` (el id de la primera, que es el `tramoId` de los eventos) y no rigen a la vez.

create table cambios (
  id bigint generated always as identity primary key,
  -- Qué cambió: `<entidad>/<id>` dentro del módulo (por ejemplo `tramo/12`) y el tipo de cambio.
  recurso text not null check (recurso ~ '^[a-z][a-z-]*/[0-9a-z-]+$'),
  tipo text not null check (tipo ~ '^[a-z][a-z-]*$'),
  vigente_desde date not null,
  acto text,
  acto_fecha date,
  fundamento text,
  autor text not null check (btrim(autor) <> ''),
  retroactivo boolean not null,
  registrado_en timestamptz not null default now(),
  -- Con `coalesce`: una columna nula volvería nula la condición y un CHECK nulo pasa.
  constraint cambios_con_acto_o_fundamento check (coalesce(btrim(acto) <> '', false) or coalesce(btrim(fundamento) <> '', false)),
  constraint cambios_acto_con_fecha check ((acto is null) = (acto_fecha is null)),
  constraint cambios_retroactivo_con_fundamento check (not retroactivo or coalesce(btrim(fundamento) <> '', false))
);

comment on table cambios is
  'Cambios de la red con fecha de vigencia, acto o fundamento, autor y marca de retroactivo (REQ-RED-033)';

create index cambios_por_recurso on cambios (recurso, vigente_desde);

create trigger rechazar_borrado before delete on cambios
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on cambios
  for each statement execute function red_ferroviaria.rechazar_borrado();
-- Un cambio registrado no se edita: se corrige con otro cambio.
create trigger pisar before update on cambios
  for each row execute function red_ferroviaria.proteger_historia('pisar');

select plataforma.otorgar_a_app('cambios', array['select', 'insert']);

-- Versiones de un tramo. Las filas que ya estaban son la primera versión de su tramo.
alter table tramos
  add column tramo_id bigint references tramos (id),
  add column cambio_id bigint references cambios (id);

update tramos set tramo_id = id;

alter table tramos alter column tramo_id set not null;

-- La primera versión de un tramo es su propio tramo; las siguientes traen el `tramo_id` de la primera.
create function red_ferroviaria.primera_version_de_tramo() returns trigger
language plpgsql as $$
begin
  new.tramo_id := coalesce(new.tramo_id, new.id);
  if new.tramo_id <> new.id and new.cambio_id is null then
    raise exception using errcode = 'check_violation',
      message = 'red_ferroviaria.tramos: una versión nueva de un tramo necesita el cambio que la crea';
  end if;
  return new;
end;
$$;

create trigger primera_version before insert on tramos
  for each row execute function red_ferroviaria.primera_version_de_tramo();

-- Dos versiones del mismo tramo no rigen a la vez.
alter table tramos add constraint tramos_versiones_sin_superponer exclude using gist (
  tramo_id with =,
  daterange(vigente_desde, vigente_hasta) with &&
);

-- La versión sigue sin poder pisarse: se suman las columnas nuevas a las protegidas.
drop trigger pisar on tramos;
create trigger pisar before update of id, tramo_id, cambio_id, linea, ramal, km_desde, km_hasta, origen_tipo,
    origen_linea, origen_pagina, origen_fila, origen_acto, origen_fecha, vigente_desde, registrado_en on tramos
  for each row execute function red_ferroviaria.proteger_historia('pisar');
