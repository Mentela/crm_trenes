-- Sacar un tramo mal incorporado y corregir una fila mal cargada del listado de ramales (T1-497; REQ-RED-004 y REQ-RED-007;
-- circular 5, C62; contrato 5.4.2 y 9.6.7).
--
-- Como un límite mal cargado (0026), un tramo mal incorporado nunca fue de la concesión: no alcanza con ponerle
-- `vigente_hasta`. Todas sus versiones quedan marcadas con el cambio (motivo y autor) que lo dio de baja. No se borra ni se
-- pisa, pero ninguna lectura lo cuenta, a ninguna fecha, y sus km quedan libres.
--
-- Una fila del listado no se pisa: lo que decía queda en `tramos_del_listado` y cada corrección agrega la fila entera como
-- vale desde entonces. Vale la última. Su tramo es el que lleva su origen (línea, página y fila) y no está dado de baja.
--
-- No toca ninguna fila cargada. Las dos funciones que se reemplazan son las de 0026 con esas dos condiciones sumadas.

alter table tramos add column baja_cambio_id bigint;
comment on column tramos.baja_cambio_id is
  'El cambio que dio de baja el tramo porque nunca fue de la concesión; null si vale. Dado de baja no cuenta a ninguna fecha (T1-497)';

alter table tramos drop constraint tramos_sin_superponer;
alter table tramos add constraint tramos_sin_superponer exclude using gist (
  ramal with =,
  numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
  daterange(vigente_desde, vigente_hasta) with &&
) where (baja_cambio_id is null);

create index tramos_por_fila_de_origen on tramos (origen_linea, origen_pagina, origen_fila) where origen_tipo = 'anexo-i';

create function red_ferroviaria.dar_de_baja_tramo() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    raise exception using errcode = 'check_violation', constraint = 'tramo_nuevo_dado_de_baja',
      message = 'red_ferroviaria.tramos: un tramo no nace dado de baja';
  end if;
  if old.baja_cambio_id is not null or new.baja_cambio_id is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.tramos: la baja del tramo %s se registra una sola vez', old.tramo_id);
  end if;
  if not exists (
    select 1 from red_ferroviaria.cambios c
     where c.id = new.baja_cambio_id and c.tipo = 'baja-de-tramo' and c.recurso = 'tramo/' || new.tramo_id
       and c.fundamento is not null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_tramo_sin_motivo',
      message = format('red_ferroviaria.tramos: la baja del tramo %s necesita su motivo', old.tramo_id);
  end if;
  return new;
end;
$$;

create trigger dar_de_baja before update of baja_cambio_id on tramos
  for each row execute function red_ferroviaria.dar_de_baja_tramo();
create trigger nace_vigente before insert on tramos
  for each row when (new.baja_cambio_id is not null) execute function red_ferroviaria.dar_de_baja_tramo();

-- Dado de baja no se reabre: ni con otra versión del mismo tramo, que contaría, ni cambiándole hasta cuándo rige.
create function red_ferroviaria.rechazar_tramo_reabierto() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' and not exists (
    select 1 from red_ferroviaria.tramos t where t.tramo_id = new.tramo_id and t.baja_cambio_id is not null
  ) then
    return new;
  end if;
  raise exception using errcode = 'restrict_violation', constraint = 'tramo_dado_de_baja',
    message = format('red_ferroviaria.tramos: el tramo %s se dio de baja y no se reabre', new.tramo_id);
end;
$$;

-- `primera_version` completa el `tramo_id` antes: los triggers corren por orden alfabético.
create trigger sin_reabrir before insert on tramos
  for each row execute function red_ferroviaria.rechazar_tramo_reabierto();
create trigger sin_cambiar_su_vigencia before update of vigente_hasta on tramos
  for each row when (old.baja_cambio_id is not null) execute function red_ferroviaria.rechazar_tramo_reabierto();

create or replace function red_ferroviaria.rechazar_tramo_que_cruza_limite() returns trigger
language plpgsql as $$
declare
  cruce record;
begin
  -- Un candado por ramal hasta el fin de la transacción: la otra alta espera y después ve lo que esta confirmó.
  perform pg_advisory_xact_lock(hashtextextended('red_ferroviaria.limites/' || new.ramal, 0));
  if tg_table_name = 'tramos' then
    select l.id, l.km, t.id as tramo into cruce
      from (select new.id, new.ramal, new.km_desde, new.km_hasta, new.vigente_desde, new.vigente_hasta) t
      join red_ferroviaria.limites l on l.ramal = t.ramal and l.baja_cambio_id is null
     where l.km > least(t.km_desde, t.km_hasta) and l.km < greatest(t.km_desde, t.km_hasta)
       and daterange(l.vigente_desde, l.vigente_hasta) && daterange(t.vigente_desde, t.vigente_hasta)
     limit 1;
  else
    select new.id, new.km, t.id as tramo into cruce
      from red_ferroviaria.tramos t
     where t.ramal = new.ramal and t.baja_cambio_id is null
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

-- Sin claves foráneas, como el resto del esquema: así el TRUNCATE de `tramos_del_listado` sigue llegando a
-- `rechazar_borrado()`.
create table correcciones_de_filas_del_listado (
  id bigint generated always as identity primary key,
  fila_id bigint not null,
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  entre text check (btrim(entre) <> ''),
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  longitud_impresa numeric(9, 3) not null check (longitud_impresa >= 0),
  vias smallint check (vias between 1 and 9),
  km_via_impreso numeric(10, 3) check (km_via_impreso >= 0),
  situacion text not null check (situacion in ('en-operacion', 'sin-operacion')),
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint correcciones_de_filas_del_listado_con_largo check (km_desde <> km_hasta)
);

create index correcciones_de_filas_del_listado_por_fila on correcciones_de_filas_del_listado (fila_id, id desc);

comment on table correcciones_de_filas_del_listado is
  'Correcciones de las filas mal cargadas de los listados de ramales: cada una es la fila entera como vale desde entonces; vale la última (REQ-RED-004)';
comment on column correcciones_de_filas_del_listado.fila_id is
  'La fila de tramos_del_listado, que conserva lo que se cargó';
comment on column correcciones_de_filas_del_listado.cambio_id is
  'El cambio que la corrigió (tabla cambios): motivo y autor';
comment on column tramos_del_listado.tramo_id is
  'El tramo con que se cargó la fila. El que vale hoy es el que lleva su línea, página y fila de origen y no está dado de baja (T1-497)';

create function red_ferroviaria.correccion_de_fila_valida() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from red_ferroviaria.tramos_del_listado f
      join red_ferroviaria.cambios c on c.id = new.cambio_id and c.tipo = 'correccion-de-fila'
       and c.recurso = 'fila-del-listado/' || f.id and c.fundamento is not null
     where f.id = new.fila_id
  ) then
    raise exception using errcode = 'check_violation', constraint = 'correccion_de_fila_sin_motivo',
      message = format('red_ferroviaria.correcciones_de_filas_del_listado: la corrección de la fila %s necesita la fila y su motivo',
                       new.fila_id);
  end if;
  return new;
end;
$$;

create trigger correccion_valida before insert on correcciones_de_filas_del_listado
  for each row execute function red_ferroviaria.correccion_de_fila_valida();
create trigger rechazar_borrado before delete on correcciones_de_filas_del_listado
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_filas_del_listado
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on correcciones_de_filas_del_listado
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- La fila se compara como vale hoy: con su última corrección, si tiene.
create or replace function red_ferroviaria.incorporacion_valida() returns trigger
language plpgsql as $$
declare
  f record;
begin
  select o.linea, o.pagina, o.fila, coalesce(c.ramal, o.ramal) as ramal, coalesce(c.km_desde, o.km_desde) as km_desde,
         coalesce(c.km_hasta, o.km_hasta) as km_hasta
    into f
    from red_ferroviaria.tramos_del_listado o
    left join lateral (
      select * from red_ferroviaria.correcciones_de_filas_del_listado x where x.fila_id = o.id order by x.id desc limit 1
    ) c on true
   where o.id = new.fila_id and o.alcance = 'fuera-de-la-concesion';
  if new.superpuesta_con is not null then
    if not exists (
      select 1 from red_ferroviaria.tramos t
       where t.tramo_id = new.superpuesta_con and t.baja_cambio_id is null and t.ramal = f.ramal
         and greatest(least(t.km_desde, t.km_hasta), least(f.km_desde, f.km_hasta))
           < least(greatest(t.km_desde, t.km_hasta), greatest(f.km_desde, f.km_hasta))
    ) then
      raise exception using errcode = 'check_violation', constraint = 'fila_sin_superposicion',
        message = format('red_ferroviaria.incorporaciones_del_listado: la fila %s, cargada fuera de la concesión, no se superpone con el tramo %s',
                         new.fila_id, new.superpuesta_con);
    end if;
  elsif not exists (
    select 1 from red_ferroviaria.tramos t
     where t.id = new.tramo_id and t.tramo_id = t.id and t.baja_cambio_id is null and t.origen_tipo = 'anexo-i'
       and t.origen_linea = f.linea and t.origen_pagina = f.pagina and t.origen_fila = f.fila and t.ramal = f.ramal
  ) then
    raise exception using errcode = 'check_violation', constraint = 'incorporacion_de_otra_fila',
      message = format('red_ferroviaria.incorporaciones_del_listado: el tramo %s no sale de la fila %s, cargada fuera de la concesión',
                       new.tramo_id, new.fila_id);
  end if;
  return new;
end;
$$;

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia. En `tramos` ya podía actualizar (0002).
select plataforma.otorgar_a_app('correcciones_de_filas_del_listado', array['select', 'insert']);
