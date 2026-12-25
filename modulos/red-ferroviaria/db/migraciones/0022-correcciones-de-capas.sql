-- Corregir un segmento de una capa de la vía que estaba mal cargado (T1-444; REQ-RED-008 a REQ-RED-011 y REQ-RED-033).
--
-- Un cambio («cambió tal día») ya entraba en la tabla: la versión vigente recibe su baja y empieza otra (0007). Lo mal
-- cargado vale desde el principio de la versión equivocada, y dos versiones no rigen los mismos días. Por eso la
-- equivocada queda marcada como reemplazada, con el cambio (motivo, autor y acto) que la reemplazó, y su lugar lo ocupa
-- una versión nueva. No se borra ni se pisa: sigue en la tabla con lo que decía (contrato 24.3.3), pero no se lee como
-- parte de la red ni cuenta para la superposición. La marca se pone una sola vez y no se saca.
--
-- La base sostiene que nada se pierda: al confirmar la transacción, los días de una versión reemplazada tienen que estar
-- cubiertos por otras versiones del mismo segmento. La única excepción es corregir el inicio (cambio de tipo
-- `correccion-del-inicio`): los días de antes del inicio nuevo quedan sin versión, porque el segmento no regía.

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

-- Qué cambio respalda cada dato de una versión. Corregir un dato deja a la versión con el cambio nuevo, pero los demás
-- siguen respaldados por el suyo: el acto de la AC que fijó la clase exigida no se pierde al cargar la recibida.
alter table segmentos_de_capa add column respaldos jsonb
  constraint segmentos_de_capa_respaldos check (jsonb_typeof(respaldos) = 'object');
comment on column segmentos_de_capa.respaldos is
  'El id del cambio que respalda cada dato (via, kmDesde, kmHasta, inicio, valor/<dato>); null si todos son de cambio_id (T1-444)';
create trigger pisar_respaldos before update of respaldos on segmentos_de_capa
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- La clase exigida se compara con la versión a la que reemplaza la nueva: la que se marcó en esta misma transacción y
-- regía ese día. Si no se reemplaza ninguna, con la que vale y empieza ese día o antes. Una reemplazada por una corrección
-- anterior ya no cuenta: no es lo que regía. La exigida solo la cambia un acto de la AC (contrato 9.6.7),
-- también cuando estaba mal cargada. Los km y la vía dicen dónde rige, y el inicio, desde cuándo: moverlos en un segmento
-- con exigida también pide el acto.
create or replace function red_ferroviaria.version_de_segmento() returns trigger
language plpgsql as $$
declare
  anterior record;
begin
  if new.reemplazada_por is not null then
    raise exception using errcode = 'check_violation', constraint = 'version_nueva_ya_reemplazada',
      message = 'red_ferroviaria.segmentos_de_capa: una versión no nace reemplazada';
  end if;
  new.segmento_id := coalesce(new.segmento_id, new.id);
  if new.segmento_id <> new.id and new.capa = 'clase' then
    select s.valor ->> 'exigida' as exigida, s.rango_de_via as via, least(s.km_desde, s.km_hasta) as desde,
           greatest(s.km_desde, s.km_hasta) as hasta
      into anterior
      from red_ferroviaria.segmentos_de_capa s
     where s.segmento_id = new.segmento_id and s.id <> new.id and s.vigente_desde <= new.vigente_desde
       -- `xmin` es la transacción que escribió la fila por última vez.
       and (s.reemplazada_por is null or s.xmin = pg_current_xact_id()::xid)
     order by (s.reemplazada_por is not null and (s.vigente_hasta is null or s.vigente_hasta > new.vigente_desde)) desc,
              s.vigente_desde desc, s.id desc
     limit 1;
    -- `rango_de_via` de la nueva todavía no está calculado: es una columna generada.
    if (anterior.exigida is distinct from new.valor ->> 'exigida' or (anterior.exigida is not null and (
      anterior.via <> case new.via when 'ascendente' then int4range(1, 2) when 'descendente' then int4range(2, 3)
                                   else int4range(1, 3) end
      or anterior.desde <> least(new.km_desde, new.km_hasta) or anterior.hasta <> greatest(new.km_desde, new.km_hasta)
    ))) and not exists (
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
declare
  cubiertos datemultirange;
  descubiertos datemultirange;
  del_cambio record;
begin
  select range_agg(daterange(s.vigente_desde, s.vigente_hasta)) into cubiertos
    from red_ferroviaria.segmentos_de_capa s
   where s.segmento_id = new.segmento_id and s.reemplazada_por is null;
  descubiertos := datemultirange(daterange(new.vigente_desde, new.vigente_hasta)) - coalesce(cubiertos, '{}');
  if isempty(descubiertos) then
    return null;
  end if;
  select c.tipo, c.acto into del_cambio from red_ferroviaria.cambios c where c.id = new.reemplazada_por;
  if cubiertos is null or del_cambio.tipo <> 'correccion-del-inicio' or not descubiertos << cubiertos then
    raise exception using errcode = 'check_violation', constraint = 'reemplazo_sin_version',
      message = format('red_ferroviaria.segmentos_de_capa: los días de la versión %s quedarían sin ninguna', new.id);
  end if;
  if new.capa = 'clase' and new.valor ->> 'exigida' is not null and del_cambio.acto is null then
    raise exception using errcode = 'check_violation', constraint = 'clase_exigida_sin_acto',
      message = format('red_ferroviaria: el inicio de la clase exigida del segmento %s no cambia sin un acto de la AC',
                       new.segmento_id);
  end if;
  return null;
end;
$$;

create constraint trigger reemplazo_cubierto after update of reemplazada_por on segmentos_de_capa
  deferrable initially deferred
  for each row execute function red_ferroviaria.reemplazo_cubierto();
