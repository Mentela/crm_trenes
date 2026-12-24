-- El cierre manual de las fotos perdidas de las observaciones (T1-398; REQ-BIE-005; contrato 6.1.5, 6.3.5 y 9.6.7; ADR
-- 0002). El pliego no lo prevé: la regla es del sistema (plan/decisiones.md, 2026-12-24).
--
-- La conciliación no da por perdidas solas más de 10 fotos de una línea en una corrida, y con el informe inicial cerrado
-- ya no se pueden reenviar (contrato 6.3.5). Un usuario del concesionario pide cerrarlas, con motivo escrito, y otro lo
-- confirma o lo rechaza. `fallida` no vuelve atrás, así que la base también exige lo que se puede exigir acá:
--   - un pedido nace `abierto` y se responde una sola vez, y responde otra persona que la que pidió;
--   - una foto está en un solo pedido abierto a la vez, y entra solo si está `pendiente`;
--   - un pedido se confirma solo con todas sus fotos `fallida`; mientras tanto no cambia el estado de ninguna.
-- Lo que respondió el almacén, con su versión y su retención, queda en la auditoría; acá, solo por qué se da por perdida.

create table pedidos_de_cierre_de_fotos (
  id text primary key check (id ~ '^cdf_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- La línea de los bienes de sus fotos al pedir: un pedido es de una sola. Se autoriza por el bien actual de cada foto.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  motivo text not null check (btrim(motivo) <> '' and length(motivo) <= 1000),
  -- Cuántas fotos tiene (`fotos_de_pedido_de_cierre`): el tope de `MAXIMO_DE_FOTOS_POR_CIERRE`.
  cantidad integer not null check (cantidad between 1 and 20),
  pedido_por text not null check (btrim(pedido_por) <> ''),
  pedido_en timestamptz not null,
  estado text not null default 'abierto' constraint estado_conocido
    check (estado in ('abierto', 'confirmado', 'rechazado')),
  respondido_por text check (btrim(respondido_por) <> ''),
  respondido_en timestamptz,
  motivo_del_rechazo text check (btrim(motivo_del_rechazo) <> '' and length(motivo_del_rechazo) <= 1000),
  unique (id, empresa_id),
  constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado = 'abierto' then 2 else 0 end
    and (motivo_del_rechazo is not null) = (estado = 'rechazado')
  ),
  -- Separación de funciones: el mismo id con otras mayúsculas o espacios no es otra persona.
  constraint responde_otra_persona check (
    respondido_por is null or lower(btrim(respondido_por)) <> lower(btrim(pedido_por))
  )
);

create index pedidos_de_cierre_de_fotos_por_linea on pedidos_de_cierre_de_fotos (empresa_id, linea);

alter table fotos_de_observacion add constraint foto_de_la_empresa unique (id, empresa_id);

-- Las fotos con las que se comprueba el almacén: la `guardada` más reciente y la más cercana a cada foto pedida.
create index fotos_de_observacion_guardadas on fotos_de_observacion (intentada_en, id)
  where estado = 'guardada' and archivo_version is not null;

create table fotos_de_pedido_de_cierre (
  pedido_id text not null,
  foto_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  -- Lo que respondió el almacén al pedir.
  hallazgo text not null check (hallazgo in ('archivo-ausente', 'sin-retencion-compliance')),
  primary key (pedido_id, foto_id),
  foreign key (pedido_id, empresa_id) references pedidos_de_cierre_de_fotos (id, empresa_id),
  foreign key (foto_id, empresa_id) references fotos_de_observacion (id, empresa_id)
);

create index fotos_de_pedido_de_cierre_por_foto on fotos_de_pedido_de_cierre (foto_id);

-- Una foto entra a un pedido abierto, sin pasar su cantidad, solo si está `pendiente` y en ningún otro abierto. La fila
-- de la foto tomada ordena dos pedidos a la vez: el segundo espera al primero y, en READ COMMITTED, lo ve.
create function bienes.foto_en_un_solo_pedido_abierto() returns trigger
language plpgsql as $$
declare
  estado_de_la_foto text;
  pedido record;
begin
  select f.estado into estado_de_la_foto from bienes.fotos_de_observacion f where f.id = new.foto_id for update;
  if estado_de_la_foto is distinct from 'pendiente' then
    raise exception 'bienes.%: solo se pide cerrar una foto pendiente', tg_table_name
      using errcode = 'check_violation';
  end if;
  select p.estado, p.cantidad into pedido from bienes.pedidos_de_cierre_de_fotos p where p.id = new.pedido_id for update;
  if pedido.estado is distinct from 'abierto'
     or (select count(*) from bienes.fotos_de_pedido_de_cierre i where i.pedido_id = new.pedido_id) >= pedido.cantidad then
    raise exception 'bienes.%: el pedido ya se respondió o ya tiene todas sus fotos', tg_table_name
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from bienes.fotos_de_pedido_de_cierre i
      join bienes.pedidos_de_cierre_de_fotos p on p.id = i.pedido_id
     where i.foto_id = new.foto_id and i.pedido_id <> new.pedido_id and p.estado = 'abierto'
  ) then
    raise exception 'bienes.%: la foto ya está en un pedido de cierre abierto', tg_table_name
      using errcode = 'unique_violation', constraint = 'un_pedido_abierto_por_foto';
  end if;
  return new;
end;
$$;

create trigger foto_en_un_solo_pedido_abierto before insert on fotos_de_pedido_de_cierre
  for each row execute function bienes.foto_en_un_solo_pedido_abierto();

create function bienes.pedido_de_cierre_nace_abierto() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'abierto' then
    raise exception 'bienes.%: un pedido de cierre nace abierto', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger pedido_de_cierre_nace_abierto before insert on pedidos_de_cierre_de_fotos
  for each row execute function bienes.pedido_de_cierre_nace_abierto();

-- El único cambio de un pedido es su respuesta, una sola vez. Confirmado, sus fotos ya están todas `fallida`: el cierre
-- y la confirmación van en la misma transacción.
create function bienes.pedido_de_cierre_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.empresa_id, new.linea, new.motivo, new.cantidad, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.empresa_id, old.linea, old.motivo, old.cantidad, old.pedido_por, old.pedido_en) then
    raise exception 'bienes.%: un pedido de cierre solo se confirma o se rechaza, una vez', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  if new.estado = 'confirmado' and new.cantidad <> (
    select count(*) from bienes.fotos_de_pedido_de_cierre i
      join bienes.fotos_de_observacion f on f.id = i.foto_id
     where i.pedido_id = new.id and f.estado = 'fallida'
  ) then
    raise exception 'bienes.%: un pedido se confirma con todas sus fotos cerradas', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger pedido_de_cierre_se_responde before update on pedidos_de_cierre_de_fotos
  for each row execute function bienes.pedido_de_cierre_se_responde();

create trigger rechazar_borrado before delete on pedidos_de_cierre_de_fotos
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_de_cierre_de_fotos
  for each statement execute function bienes.rechazar_borrado();

create trigger rechazar_borrado before delete on fotos_de_pedido_de_cierre
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on fotos_de_pedido_de_cierre
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on fotos_de_pedido_de_cierre
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011): agrega el pedido y lo responde; las fotos del pedido no cambian.
select plataforma.otorgar_a_app('pedidos_de_cierre_de_fotos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('fotos_de_pedido_de_cierre', array['select', 'insert']);
