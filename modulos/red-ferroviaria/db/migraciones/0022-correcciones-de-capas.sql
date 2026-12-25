-- Corregir un segmento de una capa de la vía que estaba mal cargado (T1-444; REQ-RED-008 a REQ-RED-011 y REQ-RED-033).
--
-- Un cambio («cambió tal día») ya entraba en la tabla: la versión vigente recibe su baja y empieza otra (0007). Lo mal
-- cargado vale desde el principio de la versión equivocada, y dos versiones no rigen los mismos días. Por eso la
-- equivocada queda marcada como reemplazada, con el cambio (motivo, autor y acto) que la reemplazó, y su lugar lo ocupa
-- una versión nueva. No se borra ni se pisa: sigue en la tabla con lo que decía (contrato 24.3.3), pero no se lee como
-- parte de la red ni cuenta para la superposición. La marca se pone una sola vez y no se saca.
--
-- La base sostiene que nada se pierda: al confirmar la transacción, los días de una versión reemplazada tienen que estar
-- cubiertos por otras versiones del mismo segmento.

alter table segmentos_de_capa add column reemplazada_por bigint;
comment on column segmentos_de_capa.reemplazada_por is
  'El cambio que reemplazó esta versión porque estaba mal cargada; null si vale (REQ-RED-033; T1-444)';
comment on column segmentos_de_capa.fila_del_anexo_iii_id is
  'La fila del anexo III de la que salió el segmento, también si después se corrigió; null si se cargó por acto o relevamiento';

alter table segmentos_de_capa drop constraint segmentos_de_capa_sin_superponer;
alter table segmentos_de_capa add constraint segmentos_de_capa_sin_superponer exclude using gist (
  ramal with =,
  capa with =,
  rango_de_via with &&,
  numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta), '[)') with &&,
  daterange(vigente_desde, vigente_hasta) with &&
) where (reemplazada_por is null);

-- La clase exigida se compara con la última registrada que empieza ese día o antes, no con la última del segmento: la
-- versión nueva puede ocupar el lugar de una del medio. La exigida solo la cambia un acto de la AC (contrato 9.6.7),
-- también cuando estaba mal cargada.
create or replace function red_ferroviaria.version_de_segmento() returns trigger
language plpgsql as $$
declare
  exigida_anterior text;
begin
  if new.reemplazada_por is not null then
    raise exception using errcode = 'check_violation', constraint = 'version_nueva_ya_reemplazada',
      message = 'red_ferroviaria.segmentos_de_capa: una versión no nace reemplazada';
  end if;
  new.segmento_id := coalesce(new.segmento_id, new.id);
  if new.segmento_id <> new.id and new.capa = 'clase' then
    select s.valor ->> 'exigida' into exigida_anterior
      from red_ferroviaria.segmentos_de_capa s
     where s.segmento_id = new.segmento_id and s.id <> new.id and s.vigente_desde <= new.vigente_desde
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

create function red_ferroviaria.reemplazar_segmento() returns trigger
language plpgsql as $$
begin
  if old.reemplazada_por is not null or new.reemplazada_por is null then
    raise exception using errcode = 'restrict_violation',
      message = format('red_ferroviaria.segmentos_de_capa: el reemplazo de la versión %s se registra una sola vez',
                       old.id);
  end if;
  if not exists (
    select 1 from red_ferroviaria.cambios c where c.id = new.reemplazada_por and c.fundamento is not null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'reemplazo_sin_motivo',
      message = format('red_ferroviaria.segmentos_de_capa: el reemplazo de la versión %s necesita su motivo', old.id);
  end if;
  return new;
end;
$$;

create trigger reemplazar before update of reemplazada_por on segmentos_de_capa
  for each row execute function red_ferroviaria.reemplazar_segmento();

create function red_ferroviaria.reemplazo_cubierto() returns trigger
language plpgsql as $$
begin
  if not coalesce((
    select range_agg(daterange(s.vigente_desde, s.vigente_hasta)) @> daterange(new.vigente_desde, new.vigente_hasta)
      from red_ferroviaria.segmentos_de_capa s
     where s.segmento_id = new.segmento_id and s.reemplazada_por is null
  ), false) then
    raise exception using errcode = 'check_violation', constraint = 'reemplazo_sin_version',
      message = format('red_ferroviaria.segmentos_de_capa: los días de la versión %s quedarían sin ninguna', new.id);
  end if;
  return null;
end;
$$;

create constraint trigger reemplazo_cubierto after update of reemplazada_por on segmentos_de_capa
  deferrable initially deferred
  for each row execute function red_ferroviaria.reemplazo_cubierto();
