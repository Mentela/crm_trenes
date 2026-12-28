-- La salida para una foto pendiente cuyo control también se perdió (T1-423; REQ-BIE-005; contrato 6.3.5; ADR 0002). El
-- pliego no la prevé: la regla es del sistema.
--
-- El almacén se comprueba con la foto `guardada` más cercana a cada pedida. Si esa ya no está o no tiene la retención, el
-- cierre manual usa la siguiente que esté bien de cada lado. La que se perdió queda registrada acá para que alguien la
-- investigue: su estado no cambia. Y el pedido dice cuál se salteó, para que lo vea quien confirma.
--
-- Agrega dos tablas: no toca ninguna fila ni ninguna restricción que ya exista.

-- Una fila por foto y por lo que se vio: si primero no tenía la retención y después no está, son dos.
create table fotos_guardadas_perdidas (
  foto_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  hallazgo text not null check (hallazgo in ('archivo-ausente', 'sin-retencion-compliance')),
  -- Quién pidió o confirmó el cierre con el que se supo: puede ser de otra empresa que la foto, y ninguna ruta lo muestra (7.2.10.2).
  registrada_por text not null check (btrim(registrada_por) <> ''),
  registrada_en timestamptz not null,
  primary key (foto_id, hallazgo),
  foreign key (foto_id, empresa_id) references fotos_de_observacion (id, empresa_id)
);

create index fotos_guardadas_perdidas_por_empresa on fotos_guardadas_perdidas (empresa_id, foto_id);

-- Los controles que se saltearon por cada foto de un pedido. Se autorizan a través del pedido. El control puede ser de
-- otra empresa: la respuesta lo cuenta sin nombrarlo.
create table controles_salteados_del_cierre (
  pedido_id text not null,
  foto_id text not null,
  control_id text not null,
  hallazgo text not null,
  primary key (pedido_id, foto_id, control_id),
  foreign key (pedido_id, foto_id) references fotos_de_pedido_de_cierre (pedido_id, foto_id),
  -- No se saltea ninguna sin que quede registrada como perdida.
  foreign key (control_id, hallazgo) references fotos_guardadas_perdidas (foto_id, hallazgo)
);

create index controles_salteados_del_cierre_por_control on controles_salteados_del_cierre (control_id, hallazgo);

create function bienes.solo_una_guardada_se_registra_perdida() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from bienes.fotos_de_observacion f where f.id = new.foto_id and f.estado <> 'guardada'
  ) then
    return new;
  end if;
  raise exception 'bienes.%: solo una foto guardada se registra como perdida', tg_table_name
    using errcode = 'check_violation';
end;
$$;

create trigger solo_una_guardada_se_registra_perdida before insert on fotos_guardadas_perdidas
  for each row execute function bienes.solo_una_guardada_se_registra_perdida();

-- Lo que se salteó se dice al pedir: a un pedido ya respondido no se le agrega nada que quien respondió no haya visto.
create function bienes.control_salteado_de_un_pedido_abierto() returns trigger
language plpgsql as $$
declare
  estado_del_pedido text;
begin
  select p.estado into estado_del_pedido
    from bienes.pedidos_de_cierre_de_fotos p where p.id = new.pedido_id for update;
  if estado_del_pedido is distinct from 'abierto' then
    raise exception 'bienes.%: el pedido ya se respondió', tg_table_name using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger control_salteado_de_un_pedido_abierto before insert on controles_salteados_del_cierre
  for each row execute function bienes.control_salteado_de_un_pedido_abierto();

create trigger rechazar_borrado before delete on fotos_guardadas_perdidas
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on fotos_guardadas_perdidas
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on fotos_guardadas_perdidas
  for each row execute function bienes.constancia_inmutable();

create trigger rechazar_borrado before delete on controles_salteados_del_cierre
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on controles_salteados_del_cierre
  for each statement execute function bienes.rechazar_borrado();
create trigger constancia_inmutable before update on controles_salteados_del_cierre
  for each row execute function bienes.constancia_inmutable();

-- La aplicación (crm_app, ADR 0011) lee y agrega; no cambia ni borra.
select plataforma.otorgar_a_app('fotos_guardadas_perdidas', array['select', 'insert']);
select plataforma.otorgar_a_app('controles_salteados_del_cierre', array['select', 'insert']);
