-- Tramos concesionados de cada ramal (REQ-RED-001; PBCG 3.2.2.1 inc. 1 ap. a; PBCP de cada línea, art. 3.1 y anexo 1
-- «Ramales objeto de la Concesión»; contrato 6.2.1). La línea y el ramal son de `plataforma/red` (ADR 0009 §1): el caso
-- de uso los lee en su transacción; acá se guardan como texto, sin clave foránea a otro esquema.
--
-- Cada tramo guarda su origen: la línea, página y fila del listado del anexo I, o el acto de afectación posterior del
-- Concedente con su fecha. Sin origen la base lo rechaza, además del dominio. Los km son las progresivas globales del
-- ramal (técnico 25.3.7.10), en milésimas de km; pueden ser descendentes (km desde mayor que km hasta).
--
-- Dos tramos del mismo ramal no comparten km mientras rigen a la vez (exclusión con `btree_gist`, que crea la 0002 de
-- `plataforma/red`, migrada antes por ser dependencia del paquete). Los contiguos comparten solo un extremo y valen.
--
-- Conservación: REQ-RED-001 no pide una fecha propia. Un tramo es dato maestro que se conserva toda la concesión y 10
-- años más como todo registro (contrato 24.3.3), y la tabla no admite DELETE ni TRUNCATE ni que se pise una versión.

create table tramos (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  origen_tipo text not null check (origen_tipo in ('anexo-i', 'acto-de-afectacion')),
  -- Anexo I del PBCP de la línea: página y fila del listado de ramales.
  origen_linea text,
  origen_pagina integer,
  origen_fila integer,
  -- Acto de afectación posterior (contrato 6.2.1) y su fecha.
  origen_acto text,
  origen_fecha date,
  vigente_desde date not null,
  vigente_hasta date,
  registrado_en timestamptz not null default now(),
  constraint tramos_con_largo check (km_desde <> km_hasta),
  constraint tramos_vigencia check (vigente_hasta > vigente_desde),
  -- Con `coalesce`: una columna nula volvería nula la condición y un CHECK nulo pasa.
  constraint tramos_con_origen check (coalesce(
    (origen_tipo = 'anexo-i'
      and origen_linea = linea and origen_pagina > 0 and origen_fila > 0
      and origen_acto is null and origen_fecha is null)
    or (origen_tipo = 'acto-de-afectacion'
      and btrim(origen_acto) <> '' and origen_fecha is not null and vigente_desde >= origen_fecha
      and origen_linea is null and origen_pagina is null and origen_fila is null),
    false)),
  constraint tramos_sin_superponer exclude using gist (
    ramal with =,
    numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
    daterange(vigente_desde, vigente_hasta) with &&
  )
);

comment on table tramos is 'Tramos concesionados de cada ramal con su origen en el anexo I o el acto de afectación (REQ-RED-001)';

create trigger rechazar_borrado before delete on tramos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on tramos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update of id, linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
    origen_fila, origen_acto, origen_fecha, vigente_desde, registrado_en on tramos
  for each row execute function red_ferroviaria.proteger_historia('pisar');
create trigger baja before update of vigente_hasta on tramos
  for each row execute function red_ferroviaria.proteger_historia('baja');

-- ADR 0011: la aplicación lee, agrega y pone la baja; nunca borra.
select plataforma.otorgar_a_app('tramos', array['select', 'insert', 'update']);
