-- La hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87). Contrato 5.5.2: desde la TdP el riesgo de la
-- operación es del concesionario, y lo anterior, de BCyL y del concedente; contrato 7.1.1 y técnico 9.1.1 a 9.1.3: el
-- sistema de tráfico opera desde ese momento. Hay un solo instante por línea.
--
-- La fecha y la referencia son las del Acta de TdP que confirmó la red; el pliego no da la hora: la carga una persona de
-- la concesionaria con su respaldo y la confirma otra («Interpretación: validar con el asesor»). Cambiarla sigue el mismo
-- camino, con motivo.
--
--   - `pedidos_de_toma_de_posesion`: cada hora cargada. Nace pendiente y termina una vez, confirmada o descartada. Las
--     confirmadas, por versión, son el historial.
--   - `tomas_de_posesion`: la que rige, una fila por línea. Solo la escribe un pedido confirmado, y es idéntica a él.
--
-- Son de la línea entera: no llevan ramal. Se conservan todo el plazo (técnico 9.2.5), sin fecha de conservación propia.

-- Si dos actores son la misma persona: el mismo id con otras mayúsculas u otros espacios no es otra persona. Igual que
-- `esLaMismaPersona` en el dominio: los espacios son los del `\s` de JavaScript, uno por uno, y las mayúsculas van con
-- `pg_c_utf8`, que no depende de la configuración regional de la base.
create function trafico.es_la_misma_persona(a text, b text) returns boolean
language sql immutable parallel safe as $$
  select lower(regexp_replace(a, e.espacios, '', 'g') collate pg_c_utf8)
       = lower(regexp_replace(b, e.espacios, '', 'g') collate pg_c_utf8)
    from (values ('[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')) as e (espacios)
$$;

create table pedidos_de_toma_de_posesion (
  id text primary key check (id ~ '^ptp_[0-9a-f-]{36}$'),
  -- El orden de carga, para el listado: el id es al azar.
  orden bigint generated always as identity unique,
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  -- La versión de la toma de posesión que deja si se confirma: 1 la primera vez.
  version integer not null check (version >= 1),
  -- Del acta que confirmó la red (PBCG 2.1.1.1; contrato 5.4.2), leída al cargar la hora.
  fecha_del_acta date not null,
  referencia_del_acta text not null check (referencia_del_acta ~ '\S'),
  toma_de_posesion timestamptz not null,
  respaldo text not null check (respaldo ~ '\S' and length(respaldo) <= 300),
  motivo text check (motivo ~ '\S' and length(motivo) <= 1000),
  cargado_por text not null check (cargado_por ~ '\S'),
  cargado_en timestamptz not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'confirmado', 'descartado')),
  respondido_por text check (respondido_por ~ '\S'),
  respondido_en timestamptz,
  motivo_del_descarte text check (motivo_del_descarte ~ '\S' and length(motivo_del_descarte) <= 1000),
  -- El instante es del día del acta, en la hora oficial argentina.
  constraint del_dia_del_acta check (
    (toma_de_posesion at time zone 'America/Argentina/Buenos_Aires')::date = fecha_del_acta
  ),
  constraint cambio_con_motivo check (version = 1 or motivo is not null),
  constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado = 'pendiente' then 2 else 0 end
    and (motivo_del_descarte is not null) = (estado = 'descartado')
  ),
  -- Separación de funciones: quien cargó la hora no la confirma.
  constraint confirma_otra_persona check (
    estado <> 'confirmado' or not trafico.es_la_misma_persona(respondido_por, cargado_por)
  )
);

create unique index un_pedido_de_toma_de_posesion_pendiente on pedidos_de_toma_de_posesion (linea)
  where estado = 'pendiente';
create unique index una_toma_de_posesion_por_version on pedidos_de_toma_de_posesion (linea, version)
  where estado = 'confirmado';
create index pedidos_de_toma_de_posesion_por_alcance on pedidos_de_toma_de_posesion (empresa_id, linea);

create table tomas_de_posesion (
  id text primary key check (id ~ '^tdp_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Un solo instante por línea, como el acta confirmada de la red.
  linea text not null unique check (linea in ('belgrano', 'san-martin', 'urquiza')),
  version integer not null check (version >= 1),
  fecha_del_acta date not null,
  referencia_del_acta text not null,
  toma_de_posesion timestamptz not null,
  respaldo text not null,
  pedido_id text not null unique references pedidos_de_toma_de_posesion (id),
  cargada_por text not null,
  confirmada_por text not null,
  confirmada_en timestamptz not null
);

create index tomas_de_posesion_por_alcance on tomas_de_posesion (empresa_id, linea);

create function trafico.pedido_de_toma_de_posesion_nace_pendiente() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'pendiente' then
    raise exception 'trafico.%: la hora de la toma de posesión nace pendiente de otra persona', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger nace_pendiente before insert on pedidos_de_toma_de_posesion
  for each row execute function trafico.pedido_de_toma_de_posesion_nace_pendiente();

-- El único cambio de un pedido es cómo termina, una sola vez.
create function trafico.pedido_de_toma_de_posesion_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'pendiente' or new.estado = 'pendiente'
     or to_jsonb(new) - array['estado', 'respondido_por', 'respondido_en', 'motivo_del_descarte']
        is distinct from
        to_jsonb(old) - array['estado', 'respondido_por', 'respondido_en', 'motivo_del_descarte'] then
    raise exception 'trafico.%: un pedido termina una sola vez y lo cargado no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger se_responde before update on pedidos_de_toma_de_posesion
  for each row execute function trafico.pedido_de_toma_de_posesion_se_responde();

-- La que rige es la de su pedido confirmado, y cada cambio sube una versión: no se puede volver a poner un pedido viejo.
create function trafico.toma_de_posesion_segun_su_pedido() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.id, new.empresa_id, new.linea) is distinct from (old.id, old.empresa_id, old.linea) then
    raise exception 'trafico.%: la empresa y la línea de una toma de posesión no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  -- En un INSERT no hay `old`: la primera versión es la 1.
  if new.version <> coalesce(old.version, 0) + 1 or not exists (
    select 1 from trafico.pedidos_de_toma_de_posesion p
     where p.id = new.pedido_id and p.estado = 'confirmado'
       and (p.empresa_id, p.linea, p.version, p.fecha_del_acta, p.referencia_del_acta, p.toma_de_posesion, p.respaldo,
            p.cargado_por, p.respondido_por, p.respondido_en)
         = (new.empresa_id, new.linea, new.version, new.fecha_del_acta, new.referencia_del_acta, new.toma_de_posesion,
            new.respaldo, new.cargada_por, new.confirmada_por, new.confirmada_en)
  ) then
    raise exception 'trafico.%: la hora de la toma de posesión sale de un pedido confirmado por otra persona', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger segun_su_pedido before insert or update on tomas_de_posesion
  for each row execute function trafico.toma_de_posesion_segun_su_pedido();

-- Al terminar la transacción que confirma, el pedido confirmado es el que rige: no queda confirmado sin efecto.
create function trafico.toma_de_posesion_confirmada_rige() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from trafico.tomas_de_posesion t where t.pedido_id = new.id) then
    raise exception 'trafico.%: el pedido % quedó confirmado y su hora no rige', tg_table_name, new.id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create constraint trigger confirmado_rige after update on pedidos_de_toma_de_posesion
  deferrable initially deferred
  for each row when (new.estado = 'confirmado') execute function trafico.toma_de_posesion_confirmada_rige();

create trigger rechazar_borrado before delete on pedidos_de_toma_de_posesion
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_toma_de_posesion
  for each statement execute function trafico.rechazar_borrado();
create trigger rechazar_borrado before delete on tomas_de_posesion
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on tomas_de_posesion
  for each statement execute function trafico.rechazar_borrado();

-- ADR 0011: la aplicación carga, responde y deja la que rige; los triggers acotan el cambio.
select plataforma.otorgar_a_app('pedidos_de_toma_de_posesion', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('tomas_de_posesion', array['select', 'insert', 'update']);
