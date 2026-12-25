-- Dar de baja una estación, un paso a nivel, una obra de arte o un segmento de una capa de la vía que se cargó por error o
-- está en km que no son de la concesión (T1-514; REQ-RED-004 y REQ-RED-007; circular 5, C62; contrato 5.4.2 y 9.6.7).
--
-- Como un límite (0026) y un tramo (0027), lo mal cargado nunca fue de la red: no alcanza con ponerle `vigente_hasta`. La
-- baja se agrega en una tabla aparte y no en una columna de cada elemento, porque una obra no admite ningún UPDATE
-- (0012), un paso solo admite la fecha de su cierre (0011) y la estación es de `plataforma/red`, que no se toca.
-- No se borra ni se pisa nada: el elemento sigue como se cargó, y ninguna lectura lo cuenta, a ninguna fecha. La baja se
-- registra una sola vez y no se saca.
--
-- Un segmento de capa además marca sus versiones con el cambio de la baja (`reemplazada_por`, 0022): así sus km quedan libres
-- para la exclusión. Al confirmar, las dos cosas van juntas o no va ninguna.
--
-- No es la baja de un paso que existió y se cerró: esa pone `vigente_hasta` y sigue contando para las fechas de antes.
--
-- No toca ninguna fila cargada. `reemplazo_cubierto` es la de 0023 con el caso de la baja sumado; el resto es igual.

create table bajas_de_elementos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('estacion', 'paso-a-nivel', 'obra-de-arte', 'segmento-de-capa')),
  -- El id de `red.estaciones`, `pasos_a_nivel` u `obras_de_arte`, o el `segmento_id` de `segmentos_de_capa`.
  elemento_id bigint not null,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Dónde estaba al darlo de baja: un punto tiene un solo km.
  km_desde numeric(9, 3) not null,
  km_hasta numeric(9, 3) not null,
  capa text,
  -- La fila del listado de la que salió, si salió de uno.
  pagina integer check (pagina > 0),
  fila integer check (fila > 0),
  cambio_id bigint not null unique,
  registrado_en timestamptz not null default now(),
  constraint bajas_de_elementos_una_vez unique (tipo, elemento_id),
  constraint bajas_de_elementos_capa check ((tipo = 'segmento-de-capa') = (capa is not null)),
  constraint bajas_de_elementos_punto check (tipo = 'segmento-de-capa' or km_desde = km_hasta)
);

comment on table bajas_de_elementos is
  'Estaciones, pasos a nivel, obras de arte y segmentos de capa mal cargados: no cuentan a ninguna fecha (REQ-RED-004; REQ-RED-007; T1-514)';
comment on column bajas_de_elementos.cambio_id is
  'El cambio que lo dio de baja (tabla cambios): motivo y autor';

create index bajas_de_elementos_por_linea on bajas_de_elementos (linea, cambio_id desc);

create function red_ferroviaria.baja_de_elemento_valida() returns trigger
language plpgsql as $$
declare
  del_elemento text := case new.tipo when 'segmento-de-capa' then 'segmento' else new.tipo end;
  esta boolean;
begin
  if not exists (
    select 1 from red_ferroviaria.cambios c
     where c.id = new.cambio_id and c.tipo = 'baja-de-' || del_elemento
       and c.recurso = del_elemento || '/' || new.elemento_id and c.fundamento is not null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_elemento_sin_motivo',
      message = format('red_ferroviaria.bajas_de_elementos: la baja de %s/%s necesita su motivo', del_elemento, new.elemento_id);
  end if;
  if exists (select 1 from red_ferroviaria.cambios c where c.id = new.cambio_id and btrim(c.acto) = '') then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_elemento_con_acto_en_blanco',
      message = format('red_ferroviaria.bajas_de_elementos: el acto de la baja de %s/%s está en blanco', del_elemento,
                       new.elemento_id);
  end if;
  case new.tipo
    when 'paso-a-nivel' then
      esta := exists (select 1 from red_ferroviaria.pasos_a_nivel p
                       where p.id = new.elemento_id and p.linea = new.linea and p.ramal = new.ramal);
    when 'obra-de-arte' then
      esta := exists (select 1 from red_ferroviaria.obras_de_arte o
                       where o.id = new.elemento_id and o.linea = new.linea and o.ramal = new.ramal);
    when 'segmento-de-capa' then
      esta := exists (select 1 from red_ferroviaria.segmentos_de_capa s
                       where s.segmento_id = new.elemento_id and s.linea = new.linea and s.ramal = new.ramal
                         and s.capa = new.capa);
    else
      esta := exists (select 1 from red.estaciones e join red.ramales r on r.id = e.ramal
                       where e.id = new.elemento_id and r.linea = new.linea and e.ramal = new.ramal);
  end case;
  if not esta then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_elemento_desconocido',
      message = format('red_ferroviaria.bajas_de_elementos: %s/%s no está en %s, ramal %s', del_elemento, new.elemento_id,
                       new.linea, new.ramal);
  end if;
  return new;
end;
$$;

create trigger baja_valida before insert on bajas_de_elementos
  for each row execute function red_ferroviaria.baja_de_elemento_valida();
create trigger rechazar_borrado before delete on bajas_de_elementos
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on bajas_de_elementos
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on bajas_de_elementos
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- La baja de un segmento marca todas sus versiones: si quedara una, se seguiría leyendo.
create function red_ferroviaria.baja_de_segmento_completa() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from red_ferroviaria.segmentos_de_capa s
     where s.segmento_id = new.elemento_id and s.reemplazada_por is null
  ) then
    raise exception using errcode = 'check_violation', constraint = 'baja_de_segmento_incompleta',
      message = format('red_ferroviaria.bajas_de_elementos: el segmento %s se dio de baja y le queda una versión', new.elemento_id);
  end if;
  return null;
end;
$$;

create constraint trigger baja_de_segmento_completa after insert on bajas_de_elementos
  deferrable initially deferred
  for each row when (new.tipo = 'segmento-de-capa') execute function red_ferroviaria.baja_de_segmento_completa();

-- Dado de baja no se reabre con otra versión. `version_de_segmento` completa el `segmento_id` de la primera, que es nuevo.
create function red_ferroviaria.rechazar_segmento_reabierto() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from red_ferroviaria.bajas_de_elementos b
     where b.tipo = 'segmento-de-capa' and b.elemento_id = new.segmento_id
  ) then
    raise exception using errcode = 'restrict_violation', constraint = 'segmento_dado_de_baja',
      message = format('red_ferroviaria.segmentos_de_capa: el segmento %s se dio de baja y no se reabre', new.segmento_id);
  end if;
  return new;
end;
$$;

create trigger sin_reabrir before insert on segmentos_de_capa
  for each row execute function red_ferroviaria.rechazar_segmento_reabierto();

create or replace function red_ferroviaria.reemplazo_cubierto() returns trigger
language plpgsql as $$
declare
  cubiertos datemultirange;
  descubiertos datemultirange;
  del_cambio record;
  partes record;
begin
  select c.tipo, c.acto into del_cambio from red_ferroviaria.cambios c where c.id = new.reemplazada_por;
  -- Un segmento que nunca debió cargarse sale entero (T1-514): no queda ninguna versión y la baja está asentada.
  if del_cambio.tipo = 'baja-de-segmento' then
    if not exists (
      select 1 from red_ferroviaria.bajas_de_elementos b
       where b.tipo = 'segmento-de-capa' and b.elemento_id = new.segmento_id and b.cambio_id = new.reemplazada_por
    ) then
      raise exception using errcode = 'check_violation', constraint = 'baja_de_segmento_incompleta',
        message = format('red_ferroviaria.segmentos_de_capa: la baja del segmento %s no está asentada', new.segmento_id);
    end if;
    -- La exigida la cambia solo un acto de la AC, también cuando estaba mal cargada (contrato 9.6.7; 0022): sacarla igual.
    -- Uno en blanco no es un acto.
    if new.capa = 'clase' and new.valor ->> 'exigida' is not null and coalesce(btrim(del_cambio.acto), '') = '' then
      raise exception using errcode = 'check_violation', constraint = 'clase_exigida_sin_acto',
        message = format('red_ferroviaria: el segmento %s tiene clase exigida y no se da de baja sin un acto de la AC',
                         new.segmento_id);
    end if;
    return null;
  end if;
  if del_cambio.tipo = 'particion-de-segmento' then
    -- Las partes no se enciman (exclusión), así que cubren todos los km si suman el largo de la partida.
    select sum(abs(s.km_hasta - s.km_desde)) as largo,
           bool_and(coalesce(s.respaldos ->> 'valor/exigida', s.cambio_id::text)
                    = coalesce(new.respaldos ->> 'valor/exigida', new.cambio_id::text)) as mismo_respaldo,
           -- Una por segmento, entre las partes de esta versión: con dos en el mismo, sacar una después no dejaría ningún día
           -- sin versión. No mira las de otra partición (ver arriba).
           count(*) = count(distinct s.segmento_id) and bool_and(s.segmento_id = new.segmento_id or exists (
             -- El otro segmento nace al partir si su primera versión es una parte de una versión de este, no solo de esta.
             select 1 from red_ferroviaria.segmentos_de_capa f
               join red_ferroviaria.segmentos_de_capa v
                 on v.segmento_id = new.segmento_id and v.id < f.id and v.xmin = pg_current_xact_id()::xid
                and v.ramal = f.ramal and v.capa = f.capa and v.via = f.via and v.valor = f.valor
                and v.vigente_desde = f.vigente_desde and v.vigente_hasta is not distinct from f.vigente_hasta
                and least(v.km_desde, v.km_hasta) <= least(f.km_desde, f.km_hasta)
                and greatest(f.km_desde, f.km_hasta) <= greatest(v.km_desde, v.km_hasta)
               join red_ferroviaria.cambios c on c.id = v.reemplazada_por and c.tipo = 'particion-de-segmento'
              where f.id = s.segmento_id
           )) as de_la_particion
      into partes
      from red_ferroviaria.segmentos_de_capa s
     where s.reemplazada_por is null and s.id > new.id and s.linea = new.linea and s.ramal = new.ramal and s.capa = new.capa
       and s.via = new.via and s.valor = new.valor and s.vigente_desde = new.vigente_desde
       and s.vigente_hasta is not distinct from new.vigente_hasta
       and least(new.km_desde, new.km_hasta) <= least(s.km_desde, s.km_hasta)
       and greatest(s.km_desde, s.km_hasta) <= greatest(new.km_desde, new.km_hasta);
    if partes.largo is distinct from abs(new.km_hasta - new.km_desde) then
      raise exception using errcode = 'check_violation', constraint = 'particion_incompleta',
        message = format('red_ferroviaria.segmentos_de_capa: las partes de la versión %s no cubren todos sus km', new.id);
    end if;
    if not partes.de_la_particion or not exists (
      select 1 from red_ferroviaria.segmentos_de_capa s
       where s.segmento_id = new.segmento_id and s.reemplazada_por is null
    ) then
      raise exception using errcode = 'check_violation', constraint = 'particion_en_otro_segmento',
        message = format('red_ferroviaria.segmentos_de_capa: las partes de la versión %s van en el segmento %s y en uno nuevo',
                         new.id, new.segmento_id);
    end if;
    if new.valor ->> 'exigida' is not null and not partes.mismo_respaldo then
      raise exception using errcode = 'check_violation', constraint = 'clase_exigida_sin_acto',
        message = format('red_ferroviaria: partir la versión %s no cambia el acto que respalda su clase exigida', new.id);
    end if;
    return null;
  end if;
  select range_agg(daterange(s.vigente_desde, s.vigente_hasta)) into cubiertos
    from red_ferroviaria.segmentos_de_capa s
   where s.segmento_id = new.segmento_id and s.reemplazada_por is null;
  descubiertos := datemultirange(daterange(new.vigente_desde, new.vigente_hasta)) - coalesce(cubiertos, '{}');
  if isempty(descubiertos) then
    return null;
  end if;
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

-- ADR 0011: la aplicación lee y agrega; nunca borra ni cambia.
select plataforma.otorgar_a_app('bajas_de_elementos', array['select', 'insert']);
