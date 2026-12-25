-- Partir un segmento de clase de vía en un km (T1-468; REQ-RED-009 y REQ-RED-022; contrato 5.4.2 y 9.6.7).
--
-- La clase recibida se carga para el segmento entero. Si el relevamiento encuentra dos dentro de uno, el segmento se
-- parte: la primera parte sigue siendo el mismo segmento y la segunda es otro, con todas sus versiones. Ningún km cambia
-- de clase ningún día, así que no hace falta un acto de la AC, aunque los km de cada parte sean otros que los del entero.
--
-- La base no le cree al tipo del cambio: la excepción a `clase_exigida_sin_acto` vale solo para una versión igual a la
-- que se parte (vía, valor y vigencia), dentro de sus km y en km que todavía no tuvieron su parte. Al confirmar, las
-- partes tienen que cubrir todos los km de cada versión partida, con la exigida respaldada por el mismo cambio que antes,
-- y ser una del segmento que se parte y las demás de uno que nace en una partición de la misma transacción: si se las
-- quedara otro segmento, sin exigida, corregirlo después se la borraría a esos km. Que no se encimen ya lo cuida
-- `segmentos_de_capa_sin_superponer`.
--
-- Con las partes completas, otra versión de esos km ya no es una parte y pide el acto, también si se adelantan los
-- controles con `set constraints`.
--
-- Es una segunda barrera: quien controla el acto es la aplicación. Con SQL directo quedan dos huecos conocidos:
-- - una parte puede quedar en un segmento nacido en otra partición: se compara con cualquier versión de este segmento
--   tocada en la transacción, no con la que se parte. Ese segmento queda con dos versiones el mismo día, y a una se le
--   puede sacar después la exigida sin acto;
-- - un reemplazo hecho dentro de un savepoint lleva el `xmin` de la subtransacción: no se encuentra la versión anterior y
--   entra otra exigida sin acto. Ya era así en 0022.
--
-- No toca ninguna fila. Reemplaza dos funciones de 0022: `version_de_segmento` suma la excepción al principio y
-- `reemplazo_cubierto` separa el caso de la partición; el resto de las dos es igual.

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
  -- Una parte de la versión que se parte en esta misma transacción dice lo mismo de los mismos km y días. Lleva el cambio
  -- de la partición; la que pasa entera a la segunda parte, porque tenía otros km, conserva el suyo.
  if exists (
    select 1 from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.cambios c on c.id = s.reemplazada_por and c.tipo = 'particion-de-segmento'
     where s.xmin = pg_current_xact_id()::xid and s.id < new.id and s.linea = new.linea and s.ramal = new.ramal and s.capa = new.capa
       and s.via = new.via and s.valor = new.valor and s.vigente_desde = new.vigente_desde
       and s.vigente_hasta is not distinct from new.vigente_hasta
       and least(s.km_desde, s.km_hasta) <= least(new.km_desde, new.km_hasta)
       and greatest(new.km_desde, new.km_hasta) <= greatest(s.km_desde, s.km_hasta)
       and (
         exists (select 1 from red_ferroviaria.cambios n where n.id = new.cambio_id and n.tipo = 'particion-de-segmento')
         or (new.cambio_id = s.cambio_id
             and least(new.km_desde, new.km_hasta) = least(s.km_desde, s.km_hasta)
             and greatest(new.km_desde, new.km_hasta) = greatest(s.km_desde, s.km_hasta))
       )
       -- Mientras `s` valió, ninguna otra ocupaba esos km y días (exclusión): una posterior es una parte que ya entró,
       -- también si después se reemplazó.
       and not exists (
         select 1 from red_ferroviaria.segmentos_de_capa p
          where p.id > s.id and p.id <> new.id and p.ramal = s.ramal and p.capa = s.capa and p.via = s.via
            and p.vigente_desde = s.vigente_desde
            and least(p.km_desde, p.km_hasta) < greatest(new.km_desde, new.km_hasta)
            and least(new.km_desde, new.km_hasta) < greatest(p.km_desde, p.km_hasta)
       )
  ) then
    return new;
  end if;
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

create or replace function red_ferroviaria.reemplazo_cubierto() returns trigger
language plpgsql as $$
declare
  cubiertos datemultirange;
  descubiertos datemultirange;
  del_cambio record;
  partes record;
begin
  select c.tipo, c.acto into del_cambio from red_ferroviaria.cambios c where c.id = new.reemplazada_por;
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
