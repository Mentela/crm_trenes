-- Pedidos de desafectación de tramos ante el Concedente, con su reloj de respuesta (REQ-RED-032).
--
-- Contrato 6.3.1 a 6.3.3: el concesionario pide la desafectación de los tramos que no sirven por una comunicación con
-- los tramos y las razones, si no hay un pedido de Obra Adicional en curso sobre ellos. Las obras adicionales son de
-- otro módulo (OBR) que todavía no existe: el pedido guarda las que informó quien lo pidió (`obras_informadas`).
-- Contrato 6.3.4: el Concedente responde en 30 días corridos; `vence_el` es el último día. Contrato 1.2.1.15: si el
-- día 30 es inhábil, el plazo pasa al Día Hábil siguiente. La aplicación lo calcula con el calendario de feriados
-- (@crm/plazos); la base, que no conoce los feriados, exige que no sea antes del día 30, que caiga de lunes a viernes y
-- que no se corra más de nueve días (ninguna racha de días inhábiles es tan larga).
--
-- La respuesta se registra una sola vez y no se cambia: el pedido no admite DELETE ni TRUNCATE, y un UPDATE solo
-- completa la respuesta de un pedido que no la tenía. Una respuesta aprobatoria cambia el alcance con la baja de cada
-- tramo desde la fecha del acto (cambio de tipo `desafectacion` en `cambios`, REQ-RED-033); la historia se conserva.

create table pedidos_de_desafectacion (
  id bigint generated always as identity primary key,
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  comunicacion text not null check (btrim(comunicacion) <> ''),
  razones text not null check (btrim(razones) <> ''),
  pedido_el date not null,
  vence_el date not null,
  obras_informadas jsonb not null check (jsonb_typeof(obras_informadas) = 'array'),
  autor text not null check (btrim(autor) <> ''),
  registrado_en timestamptz not null default now(),
  resultado text check (resultado in ('aprobado', 'rechazado')),
  respuesta_acto text,
  respuesta_acto_fecha date,
  respuesta_fundamento text,
  -- Desde cuándo rige la desafectación aprobada (la fecha del acto, salvo otra); nula si se rechazó.
  respuesta_vigente_desde date,
  respuesta_autor text,
  respondido_en timestamptz,
  -- Contrato 6.3.4: 30 días corridos para la respuesta del Concedente; contrato 1.2.1.15: si el día 30 es inhábil,
  -- pasa al Día Hábil siguiente.
  constraint pedidos_de_desafectacion_plazo check (
    vence_el between pedido_el + 30 and pedido_el + 39 and extract(isodow from vence_el) between 1 and 5),
  -- Con `coalesce`: una columna nula volvería nula la condición y un CHECK nulo pasa.
  constraint pedidos_de_desafectacion_respuesta check (coalesce(
    (resultado is null and respuesta_acto is null and respuesta_acto_fecha is null and respuesta_fundamento is null
      and respuesta_vigente_desde is null and respuesta_autor is null and respondido_en is null)
    or (resultado is not null and btrim(respuesta_acto) <> '' and respuesta_acto_fecha >= pedido_el
      and (resultado = 'aprobado') = (respuesta_vigente_desde is not null)
      and btrim(respuesta_autor) <> '' and respondido_en is not null),
    false))
);

comment on table pedidos_de_desafectacion is
  'Pedidos de desafectación de tramos ante el Concedente con su reloj de 30 días y su respuesta (REQ-RED-032)';

-- Los tramos de cada pedido, por su `tramo_id` (el id de la primera versión; el caso de uso controla que exista). Sin
-- clave foránea a `tramos`: la tabla de tramos rechaza el TRUNCATE con su propio trigger, y una referencia desde acá lo
-- cambiaría por el error de la clave (como `bajas_por_cierre_de_cruce` con los PaN).
create table tramos_de_pedidos_de_desafectacion (
  pedido_id bigint not null references pedidos_de_desafectacion (id),
  tramo_id bigint not null,
  primary key (pedido_id, tramo_id)
);

comment on table tramos_de_pedidos_de_desafectacion is 'Los tramos de cada pedido de desafectación (REQ-RED-032)';

create index tramos_de_pedidos_de_desafectacion_por_tramo on tramos_de_pedidos_de_desafectacion (tramo_id);

-- La respuesta se completa una vez; nada más del pedido cambia.
create function red_ferroviaria.responder_pedido_una_vez() returns trigger
language plpgsql as $$
begin
  if old.resultado is not null then
    raise exception using errcode = 'restrict_violation',
      message = 'red_ferroviaria.pedidos_de_desafectacion: el pedido ya tiene su respuesta y no se cambia';
  end if;
  if (new.id, new.linea, new.comunicacion, new.razones, new.pedido_el, new.vence_el, new.obras_informadas, new.autor,
      new.registrado_en)
     is distinct from
     (old.id, old.linea, old.comunicacion, old.razones, old.pedido_el, old.vence_el, old.obras_informadas, old.autor,
      old.registrado_en) then
    raise exception using errcode = 'restrict_violation',
      message = 'red_ferroviaria.pedidos_de_desafectacion: un pedido no se pisa; solo se le registra la respuesta';
  end if;
  return new;
end;
$$;

create trigger responder before update on pedidos_de_desafectacion
  for each row execute function red_ferroviaria.responder_pedido_una_vez();
create trigger rechazar_borrado before delete on pedidos_de_desafectacion
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_desafectacion
  for each statement execute function red_ferroviaria.rechazar_borrado();

-- Los tramos de un pedido se registran con el pedido: a uno ya respondido no se le agregan. `for share` espera a una
-- respuesta que se está registrando en paralelo y ve su resultado.
create function red_ferroviaria.tramos_solo_de_pedidos_sin_respuesta() returns trigger
language plpgsql as $$
declare
  resultado_del_pedido text;
begin
  select p.resultado into resultado_del_pedido
    from red_ferroviaria.pedidos_de_desafectacion p
   where p.id = new.pedido_id
     for share;
  if resultado_del_pedido is not null then
    raise exception using errcode = 'insufficient_privilege',
      message = format('red_ferroviaria.tramos_de_pedidos_de_desafectacion: el pedido %s ya tiene su respuesta y no '
                       'se le agregan tramos', new.pedido_id);
  end if;
  return new;
end;
$$;

create trigger agregar before insert on tramos_de_pedidos_de_desafectacion
  for each row execute function red_ferroviaria.tramos_solo_de_pedidos_sin_respuesta();
create trigger rechazar_borrado before delete on tramos_de_pedidos_de_desafectacion
  for each row execute function red_ferroviaria.rechazar_borrado();
create trigger rechazar_truncate before truncate on tramos_de_pedidos_de_desafectacion
  for each statement execute function red_ferroviaria.rechazar_borrado();
create trigger pisar before update on tramos_de_pedidos_de_desafectacion
  for each row execute function red_ferroviaria.proteger_historia('pisar');

-- ADR 0011: la aplicación lee, agrega y registra la respuesta; nunca borra.
select plataforma.otorgar_a_app('pedidos_de_desafectacion', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('tramos_de_pedidos_de_desafectacion', array['select', 'insert']);
