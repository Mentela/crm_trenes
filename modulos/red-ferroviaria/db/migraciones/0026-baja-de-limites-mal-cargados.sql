-- Dar de baja un límite de la concesión que se cargó mal (T1-433; REQ-RED-007 y REQ-RED-033; circular 5, C62; contrato
-- 5.4.2 y 6.2.1).
--
-- Un límite mal cargado nunca fue un límite: no alcanza con ponerle `vigente_hasta`, que lo dejaría rigiendo para las
-- fechas de antes. Queda marcado con el cambio (motivo y autor) que lo dio de baja. No se borra ni se pisa: sigue en la
-- tabla con lo que decía (contrato 24.3.3), pero ninguna lectura lo cuenta, a ninguna fecha. La marca se pone una sola vez
-- y no se saca. Su punto queda libre: el límite correcto puede ir en el mismo km.
--
-- Una fila del listado de ramales que se cargó «fuera de la concesión» por ese límite no tiene tramo (0005) y no se pisa.
-- Si sin él ya no queda más allá de ningún límite, su tramo se da de alta y la fila queda anotada en
-- `incorporaciones_del_listado`. La que se superpone con otro tramo no entra (REQ-RED-002) y queda anotada ahí mismo, con el
-- tramo con el que se superpone.
--
-- No toca ninguna fila. Como en 0022, la exclusión se reemplaza por la misma sin contar lo dado de baja, y la función de
-- 0004 suma esa condición; el resto es igual.

alter table limites add column baja_cambio_id bigint;
comment on column limites.baja_cambio_id is
  'El cambio que dio de baja el límite porque estaba mal cargado; null si vale. Dado de baja no cuenta a ninguna fecha (T1-433)';

alter table limites drop constraint limites_sin_repetir;
alter table limites add constraint limites_sin_repetir exclude using gist (
  ramal with =,
  km with =,
  daterange(vigente_desde, vigente_hasta) with &&
) where (baja_cambio_id is null);

create function red_ferroviaria.dar_de_baja_limite() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    raise exception using errcode = 'check_violation', constraint = 'limite_nuevo_dado_de_baja',
      message = 'red_ferroviaria.limites: un límite no nace dado de baja';
  end if;
  if old.baja_cambio_id is not null or new.baja_cambio_id is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.limites: la baja del límite %s se registra una sola vez', old.id);
  end if;
  if not exists (
    select 1 from red_ferroviaria.cambios c
     where c.id = new.baja_cambio_id and c.tipo = 'baja-de-limite' and c.recurso = 'limite/' || new.id
       and c.fundamento is not null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_limite_sin_motivo',
      message = format('red_ferroviaria.limites: la baja del límite %s necesita su motivo', old.id);
  end if;
  return new;
end;
$$;

create trigger dar_de_baja before update of baja_cambio_id on limites
  for each row execute function red_ferroviaria.dar_de_baja_limite();
create trigger nace_vigente before insert on limites
  for each row when (new.baja_cambio_id is not null) execute function red_ferroviaria.dar_de_baja_limite();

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

-- Sin claves foráneas, como el resto del esquema: así el TRUNCATE de `tramos_del_listado` sigue llegando a
-- `rechazar_borrado()`.
create table incorporaciones_del_listado (
  id bigint generated always as identity primary key,
  fila_id bigint not null,
  tramo_id bigint,
  superpuesta_con bigint,
  cambio_id bigint not null,
  registrado_en timestamptz not null default now(),
  constraint incorporaciones_del_listado_una_por_fila unique (fila_id),
  constraint incorporaciones_del_listado_una_por_tramo unique (tramo_id),
  constraint incorporaciones_del_listado_entra_o_no check ((tramo_id is null) <> (superpuesta_con is null))
);

comment on table incorporaciones_del_listado is
  'Qué pasó, al dar de baja un límite mal cargado, con cada fila de los listados de ramales que dejaba fuera de la concesión (REQ-RED-007)';
comment on column incorporaciones_del_listado.fila_id is
  'La fila de tramos_del_listado, que conserva el alcance con que se cargó';
comment on column incorporaciones_del_listado.tramo_id is
  'El tramo concesionado que se dio de alta para la fila; null si no entró';
comment on column incorporaciones_del_listado.superpuesta_con is
  'El tramo concesionado con el que se superpone la fila, por el que no entró (REQ-RED-002); null si entró';
comment on column incorporaciones_del_listado.cambio_id is
  'El cambio que dio de baja el límite (tabla cambios): motivo y autor';
comment on column tramos_del_listado.alcance is
  'El alcance con que se cargó la fila. Si está en incorporaciones_del_listado, ese límite se dio de baja y vale lo que dice ahí: el tramo con que entró o el que se lo impide (T1-433)';
comment on column obras_de_arte.alcance is
  'El alcance con que se cargó la obra. El que vale a una fecha sale de los límites que rigen ese día (T1-433)';

create function red_ferroviaria.incorporacion_valida() returns trigger
language plpgsql as $$
begin
  if new.superpuesta_con is not null then
    if not exists (
      select 1 from red_ferroviaria.tramos_del_listado f
        join red_ferroviaria.tramos t on t.tramo_id = new.superpuesta_con and t.ramal = f.ramal
         and greatest(least(t.km_desde, t.km_hasta), least(f.km_desde, f.km_hasta))
           < least(greatest(t.km_desde, t.km_hasta), greatest(f.km_desde, f.km_hasta))
       where f.id = new.fila_id and f.alcance = 'fuera-de-la-concesion'
    ) then
      raise exception using errcode = 'check_violation', constraint = 'fila_sin_superposicion',
        message = format('red_ferroviaria.incorporaciones_del_listado: la fila %s, cargada fuera de la concesión, no se superpone con el tramo %s',
                         new.fila_id, new.superpuesta_con);
    end if;
  elsif not exists (
    select 1 from red_ferroviaria.tramos_del_listado f
      join red_ferroviaria.tramos t on t.origen_tipo = 'anexo-i' and t.origen_linea = f.linea
       and t.origen_pagina = f.pagina and t.origen_fila = f.fila and t.ramal = f.ramal
     where f.id = new.fila_id and f.alcance = 'fuera-de-la-concesion' and t.id = new.tramo_id and t.tramo_id = t.id
  ) then
    raise exception using errcode = 'check_violation', constraint = 'incorporacion_de_otra_fila',
      message = format('red_ferroviaria.incorporaciones_del_listado: el tramo %s no sale de la fila %s, cargada fuera de la concesión',
                       new.tramo_id, new.fila_id);
  end if;
  return new;
end;
$$;

create trigger incorporacion_valida before insert on incorporaciones_del_listado
  for each row execute function red_ferroviaria.incorporacion_valida();
create trigger rechazar_borrado before delete on incorporaciones_del_listado
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on incorporaciones_del_listado
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on incorporaciones_del_listado
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia. En `limites` ya podía actualizar (0004).
select plataforma.otorgar_a_app('incorporaciones_del_listado', array['select', 'insert']);
