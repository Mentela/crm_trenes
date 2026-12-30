-- La hora mal informada de un paso se corrige entre dos personas (REQ-TRA-001; T2-101). Contrato 5.5.2: de la hora del
-- primer paso sale de quién es el tren. Los pasos no se editan ni se borran (técnico 9.2.5), así que la corrección es un
-- registro aparte que apunta al paso: `transiciones_de_circulacion` y su marca de desfase no cambian.
--
--   - `pedidos_de_correccion_de_hora`: cada corrección pedida. Nace pendiente y termina una vez, confirmada por otra
--     persona o descartada, como los de la toma de posesión (0004). No reescribe nada: la confirmada de mayor versión es
--     la que vale, y las otras quedan como historial.
--   - `pasos_de_circulacion`: cada paso con la hora que vale. Todo lo que decide de quién es un hecho lee esta vista.

-- Para que la corrección lleve siempre el alcance de su paso (clave foránea).
alter table transiciones_de_circulacion
  add constraint paso_con_su_alcance unique (id, circulacion_id, empresa_id, operador_empresa_id, linea, ramal);

create table pedidos_de_correccion_de_hora (
  id text primary key check (id ~ '^pch_[0-9a-f-]{36}$'),
  -- El orden de carga, para el listado: el id es al azar.
  orden bigint generated always as identity unique,
  transicion_id text not null,
  circulacion_id text not null,
  -- El alcance del tren: un operador ve solo las correcciones de los suyos (contrato 7.2.10.2).
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  ramal text not null,
  -- La que deja si se confirma: 1 la primera corrección del paso.
  version integer not null check (version >= 1),
  -- La que valía al pedirla: la original, o la de la corrección anterior.
  hora_anterior timestamptz not null,
  hora_corregida timestamptz not null,
  -- De quién era el hecho y de quién pasa a ser (contrato 5.5.2), al pedirla: es lo que ve quien confirma.
  lado_de text not null check (lado_de in ('pendiente', 'propia', 'bcyl')),
  lado_a text not null check (lado_a in ('pendiente', 'propia', 'bcyl')),
  motivo text not null check (motivo ~ '\S' and length(motivo) <= 1000),
  respaldo text not null check (respaldo ~ '\S' and length(respaldo) <= 300),
  pedido_por text not null check (pedido_por ~ '\S'),
  pedido_en timestamptz not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmado', 'descartado')),
  respondido_por text check (respondido_por ~ '\S'),
  respondido_en timestamptz,
  motivo_del_descarte text check (motivo_del_descarte ~ '\S' and length(motivo_del_descarte) <= 1000),
  constraint alcance_de_su_paso
    foreign key (transicion_id, circulacion_id, empresa_id, operador_empresa_id, linea, ramal)
    references transiciones_de_circulacion (id, circulacion_id, empresa_id, operador_empresa_id, linea, ramal),
  constraint corrige_la_hora check (hora_corregida <> hora_anterior),
  constraint la_hora_corregida_ya_paso check (hora_corregida <= pedido_en),
  -- Se muestra al segundo: quien confirma ve lo mismo que se guarda.
  constraint hora_corregida_sin_fraccion_de_segundo check (extract(microseconds from hora_corregida) % 1000000 = 0),
  -- Sin la toma de posesión fijada, los dos lados están pendientes.
  constraint los_dos_lados check ((lado_de = 'pendiente') = (lado_a = 'pendiente')),
  constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado = 'pendiente' then 2 else 0 end
    and (motivo_del_descarte is not null) = (estado = 'descartado')
  ),
  -- Separación de funciones: quien la pidió no la confirma.
  constraint confirma_otra_persona check (
    estado <> 'confirmado' or not trafico.es_la_misma_persona(respondido_por, pedido_por)
  )
);

comment on column pedidos_de_correccion_de_hora.motivo is
  'en claro: motivo de la operación; la ayuda del campo pide no escribir datos de personas (Ley 25.326)';

create unique index una_correccion_pendiente_por_paso on pedidos_de_correccion_de_hora (transicion_id)
  where estado = 'pendiente';
create unique index una_correccion_por_version on pedidos_de_correccion_de_hora (transicion_id, version)
  where estado = 'confirmado';
create index correcciones_por_circulacion on pedidos_de_correccion_de_hora (circulacion_id);
create index correcciones_por_alcance on pedidos_de_correccion_de_hora (empresa_id, linea, ramal);
create index correcciones_por_operador on pedidos_de_correccion_de_hora (operador_empresa_id, linea, ramal);

-- `hora_del_hecho` es la original y no cambia; `hora_vigente`, la que vale. Con los permisos de quien consulta: la vista no
-- le da a nadie lo que no tenga sobre las tablas.
create view pasos_de_circulacion with (security_invoker = true) as
  select t.id, t.circulacion_id, t.empresa_id, t.operador_empresa_id, t.linea, t.ramal, t.orden, t.desde, t.hacia,
         t.fuente, t.informada_por, t.hora_del_hecho, t.hora_de_recepcion, t.desfase_segundos, t.motivo,
         c.hora_corregida, coalesce(c.hora_corregida, t.hora_del_hecho) as hora_vigente
    from transiciones_de_circulacion t
    left join lateral (
      select p.hora_corregida from pedidos_de_correccion_de_hora p
       where p.transicion_id = t.id and p.estado = 'confirmado'
       order by p.version desc limit 1
    ) c on true;
comment on view pasos_de_circulacion is
  'Cada paso con la hora que vale (hora_vigente): la corregida entre dos personas o, si no hay, la original (T2-101)';

-- Una corrección nace pendiente, sobre la hora que vale y con la versión que sigue. La programación (orden 1) no se
-- corrige: no es un hecho de la operación, y su hora la puso este sistema.
create function trafico.correccion_de_hora_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente'
     or not exists (select 1 from trafico.pasos_de_circulacion p
                     where p.id = new.transicion_id and p.orden >= 2 and p.hora_vigente = new.hora_anterior)
     or new.version <> 1 + (select count(*) from trafico.pedidos_de_correccion_de_hora c
                             where c.transicion_id = new.transicion_id and c.estado = 'confirmado') then
    raise exception 'trafico.%: la corrección nace pendiente de otra persona, sobre la hora que vale en un paso ya informado', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger nace_pendiente before insert on pedidos_de_correccion_de_hora
  for each row execute function trafico.correccion_de_hora_nace_pendiente();
-- El único cambio es cómo termina, una sola vez: la misma regla de los pedidos de la toma de posesión (0004).
create trigger se_responde before update on pedidos_de_correccion_de_hora
  for each row execute function trafico.pedido_de_toma_de_posesion_se_responde();
create trigger rechazar_borrado before delete on pedidos_de_correccion_de_hora
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_correccion_de_hora
  for each statement execute function trafico.rechazar_borrado();

-- Qué trenes y hechos cambian de lado con la hora de la toma, además de cuántos (0007): con correcciones, dos cambios se
-- pueden compensar y dejar los mismos números. Es la huella de sus ids con el lado al que pasan. Nula en los pedidos
-- anteriores a esta migración, que no se tocan: la aplicación pide descartarlos y pedirlos de nuevo.
alter table pedidos_de_toma_de_posesion
  add column huella_de_los_cambios text check (huella_de_los_cambios ~ '^[0-9a-f]{64}$');

-- ADR 0011: la aplicación pide y responde; los triggers acotan el cambio.
select plataforma.otorgar_a_app('pedidos_de_correccion_de_hora', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('pasos_de_circulacion', array['select']);
