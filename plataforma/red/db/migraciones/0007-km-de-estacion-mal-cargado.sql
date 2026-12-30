-- El km mal cargado de una estación se corrige desde su primer día (T1-613; REQ-RED-012; contrato 5.4.2 y 9.6.7; ADR 0009 §1).
-- Un cambio («desde tal día está en otro km») ya entraba: cierra la versión que regía y crea otra (0002). Lo mal cargado no
-- valió nunca, y dos versiones no rigen los mismos días. Como los segmentos de capa de `red-ferroviaria`, la equivocada queda
-- marcada, con el motivo y quién la corrigió, y otra ocupa sus mismos días. No se borra ni se le cambia nada.
--
-- `red.km_de_estaciones` la leen por SQL este paquete y `modulos/red-ferroviaria`: sigue llamándose igual y con las mismas
-- columnas, pero pasa a ser una vista de las que valen. Así ninguna lectura cuenta una mal cargada, a ninguna fecha. La tabla
-- entera, con las marcadas, es `versiones_de_km_de_estaciones`.
--
-- No reescribe ni marca ninguna fila: cambia el nombre de la tabla y agrega columnas que nacen vacías.
alter table km_de_estaciones rename to versiones_de_km_de_estaciones;

alter table versiones_de_km_de_estaciones
  add column mal_cargado_motivo text,
  add column mal_cargado_por text,
  add column mal_cargado_en timestamptz,
  add column reemplaza_a bigint references versiones_de_km_de_estaciones (id),
  add constraint km_mal_cargado_con_motivo check (
    num_nulls(mal_cargado_motivo, mal_cargado_por, mal_cargado_en) = 3
    or (num_nulls(mal_cargado_motivo, mal_cargado_por, mal_cargado_en) = 0
        and btrim(mal_cargado_motivo) <> '' and btrim(mal_cargado_por) <> '')
  );

comment on table versiones_de_km_de_estaciones is
  'Versiones del km de cada estación, también las mal cargadas. Las que valen se leen en red.km_de_estaciones (T1-613)';
comment on column versiones_de_km_de_estaciones.mal_cargado_motivo is
  'Por qué se reemplazó esta versión, que estaba mal cargada; null si vale (REQ-RED-012; T1-613)';
comment on column versiones_de_km_de_estaciones.mal_cargado_por is 'Quién la corrigió: usuario:<id>';
comment on column versiones_de_km_de_estaciones.reemplaza_a is
  'La versión mal cargada a la que reemplaza, con sus mismos días; null si no reemplaza a ninguna';

-- Una marcada tiene una sola que la reemplaza.
create unique index un_reemplazo_por_km_mal_cargado on versiones_de_km_de_estaciones (reemplaza_a);

alter table versiones_de_km_de_estaciones drop constraint km_de_estaciones_sin_superponer;
alter table versiones_de_km_de_estaciones add constraint km_de_estaciones_sin_superponer
  exclude using gist (estacion with =, daterange(vigente_desde, vigente_hasta) with &&) where (mal_cargado_motivo is null);

-- Con los permisos de quien consulta: la vista no le da a nadie lo que no tenga sobre la tabla.
create view km_de_estaciones with (security_invoker = true) as
  select id, estacion, ramal, km, vigente_desde, vigente_hasta
    from versiones_de_km_de_estaciones where mal_cargado_motivo is null;
comment on view km_de_estaciones is
  'Versiones del km de cada estación que valen: no trae las mal cargadas (T1-613). Se agrega y se pone la baja como en una tabla, salvo que un «on conflict do nothing» se ignora (el alta va por un trigger) y lo superpuesto falla con 23P01';

-- El alta por la vista va con un trigger. La que PostgreSQL arma solo rechaza una sentencia que carga la estación y su km a la
-- vez (`with n as (insert into red.estaciones … returning id) insert into red.km_de_estaciones …`): repite sobre la primera
-- parte la reescritura y ve un id que nadie puso. Corre con los permisos de quien agrega: sin la baja, que crm_app no pone.
create function agregar_km_de_estacion() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if new.id is not null then
    raise exception using errcode = 'generated_always',
      message = 'red.km_de_estaciones: el id de una versión lo pone la base';
  end if;
  if new.vigente_hasta is null then
    insert into red.versiones_de_km_de_estaciones (estacion, ramal, km, vigente_desde)
    values (new.estacion, new.ramal, new.km, new.vigente_desde) returning id into new.id;
  else
    insert into red.versiones_de_km_de_estaciones (estacion, ramal, km, vigente_desde, vigente_hasta)
    values (new.estacion, new.ramal, new.km, new.vigente_desde, new.vigente_hasta) returning id into new.id;
  end if;
  return new;
end;
$$;

create trigger agregar instead of insert on km_de_estaciones
  for each row execute function agregar_km_de_estacion();

-- La marca se pone una sola vez, no se saca, y no viene con otro cambio. A la marcada tampoco se le pone la baja. Cuándo se
-- marcó lo pone la base.
create function marcar_km_mal_cargado() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if old.mal_cargado_motivo is not null then
    raise exception using errcode = 'restrict_violation',
      message = format('red.versiones_de_km_de_estaciones: la versión %s está mal cargada y ya no cambia', old.id);
  end if;
  if num_nulls(new.mal_cargado_motivo, new.mal_cargado_por) < 2 then
    if new.vigente_hasta is distinct from old.vigente_hasta then
      raise exception using errcode = 'restrict_violation',
        message = format('red.versiones_de_km_de_estaciones: la versión %s se marca mal cargada como estaba', old.id);
    end if;
    new.mal_cargado_en := now();
  end if;
  return new;
end;
$$;

create trigger marcar_mal_cargado
  before update of vigente_hasta, mal_cargado_motivo, mal_cargado_por, mal_cargado_en on versiones_de_km_de_estaciones
  for each row execute function marcar_km_mal_cargado();
create trigger pisar_reemplazo before update of reemplaza_a on versiones_de_km_de_estaciones
  for each row execute function proteger_historia('pisar');

-- Ninguna versión nace marcada. La que reemplaza a otra copia sus días: por eso crm_app no necesita poder poner la baja al
-- agregar una versión, que le permitiría reescribir la historia (0004).
create function reemplazar_km_mal_cargado() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if num_nulls(new.mal_cargado_motivo, new.mal_cargado_por, new.mal_cargado_en) < 3 then
    raise exception using errcode = 'check_violation', constraint = 'km_nace_mal_cargado',
      message = 'red.versiones_de_km_de_estaciones: una versión no nace mal cargada';
  end if;
  if new.reemplaza_a is not null then
    select v.vigente_desde, v.vigente_hasta into new.vigente_desde, new.vigente_hasta
      from red.versiones_de_km_de_estaciones v
     where v.id = new.reemplaza_a and v.estacion = new.estacion and v.mal_cargado_motivo is not null;
    if not found then
      raise exception using errcode = 'check_violation', constraint = 'km_reemplaza_a_mal_cargado',
        message = format('red.versiones_de_km_de_estaciones: la versión %s no es una mal cargada de la estación %s',
                         new.reemplaza_a, new.estacion);
    end if;
  end if;
  return new;
end;
$$;

create trigger reemplazar before insert on versiones_de_km_de_estaciones
  for each row execute function reemplazar_km_mal_cargado();

-- Al confirmar la transacción, la marcada tiene quien la reemplace: marcar no sirve para sacar una estación de la red.
create function exigir_reemplazo_del_km() returns trigger
language plpgsql
set search_path = red, public
as $$
begin
  if not exists (select 1 from red.versiones_de_km_de_estaciones v where v.reemplaza_a = new.id) then
    raise exception using errcode = 'check_violation', constraint = 'km_mal_cargado_sin_reemplazo',
      message = format('red.versiones_de_km_de_estaciones: los días de la versión %s quedarían sin km', new.id);
  end if;
  return null;
end;
$$;

create constraint trigger con_reemplazo after update of mal_cargado_motivo on versiones_de_km_de_estaciones
  deferrable initially deferred
  for each row when (new.mal_cargado_motivo is not null) execute function exigir_reemplazo_del_km();

-- La tabla conserva los permisos de las 0003 y 0004, y suma solo marcar una versión y decir a cuál reemplaza. La vista tiene
-- los mismos que tenía la tabla con ese nombre.
grant update (mal_cargado_motivo, mal_cargado_por) on versiones_de_km_de_estaciones to crm_app;
grant insert (reemplaza_a) on versiones_de_km_de_estaciones to crm_app;
select plataforma.otorgar_a_app('km_de_estaciones', array['select']);
grant insert (estacion, ramal, km, vigente_desde) on km_de_estaciones to crm_app;
grant update (vigente_hasta) on km_de_estaciones to crm_app;
