-- Entregas que agotaron sus intentos (T1-656; REQ-PLA-004; ADR 0003). El trabajo fallido queda en pg-boss, que lo borra a los
-- siete días: acá queda hasta que el evento se reciba. Una fila por destinatario y evento, sin los datos del evento ni el
-- mensaje del error, que pueden citar a una persona (Ley 25.326, art. 9): solo ids, tipo, cuántos intentos, cuándo y un código.
-- Solo agrega: no toca ninguna fila de las tablas que ya están.
create table entregas_agotadas (
  id text primary key,
  -- El suscriptor interno (`<modulo>.<proposito>`) o el id de la suscripción externa.
  suscriptor text not null,
  -- Sin `on delete`: mientras esté la fila, la base no deja borrar el evento del outbox.
  evento_id text not null references outbox (id),
  -- Solo en una entrega a un sistema externo.
  entrega_id text unique references entregas (id),
  tipo text not null,
  intentos integer not null check (intentos >= 0),
  -- La clase y el código del último error. La forma no deja entrar un mensaje por descuido (Ley 25.326, art. 9).
  codigo text not null check (codigo ~ '^[A-Za-z0-9_$][A-Za-z0-9_$ -]{0,179}$'),
  primera_vez_en timestamptz not null,
  ultima_vez_en timestamptz not null,
  -- La situación. Sin ninguna de las tres fechas, espera a que una persona pida el reenvío.
  reenvio_pedido_en timestamptz,
  reenviada_en timestamptz,
  cerrada_en timestamptz,
  cierre text check (cierre in ('recibida', 'no_realizada')),
  unique (evento_id, suscriptor),
  -- A lo sumo una: así crm_app, que solo escribe `reenvio_pedido_en`, no puede pedir otra vez una que ya se reenvió ni una
  -- cerrada.
  constraint una_sola_situacion check (num_nonnulls(reenvio_pedido_en, reenviada_en, cerrada_en) <= 1),
  constraint cierre_con_fecha check ((cerrada_en is null) = (cierre is null))
);

create index entregas_agotadas_pendientes on entregas_agotadas (primera_vez_en, id) where cerrada_en is null;

-- Una pendiente no se borra, tampoco con la dueña de la tabla: con la referencia de `evento_id`, una limpieza del outbox no
-- puede llevarse un evento que alguien todavía no recibió.
create function rechazar_borrado_de_pendiente() returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'La entrega agotada % sigue pendiente: no se borra, ni ella ni su evento', old.id
    using errcode = 'integrity_constraint_violation';
end;
$$;
revoke all on function rechazar_borrado_de_pendiente() from public;

create trigger pendiente_no_se_borra before delete on entregas_agotadas
  for each row when (old.cerrada_en is null)
  execute function rechazar_borrado_de_pendiente();

-- crm_app (la API) lista y pide el reenvío, y nada más: encolar es del worker, que es quien llega a pg-boss. Lo que lee no
-- lleva datos del evento, ni la dirección ni el secreto de una suscripción.
grant select (id, suscriptor, evento_id, entrega_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en,
  reenvio_pedido_en, reenviada_en, cerrada_en, cierre) on entregas_agotadas to crm_app;
grant update (reenvio_pedido_en) on entregas_agotadas to crm_app;

-- crm_worker hereda lo de crm_app (ADR 0018) y además registra, reenvía y cierra. Sin DELETE ni TRUNCATE, y sin UPDATE de lo
-- que dice cuál es: `id`, `suscriptor`, `evento_id`, `entrega_id`, `tipo` y `primera_vez_en`.
grant insert (id, suscriptor, evento_id, entrega_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en)
  on entregas_agotadas to crm_worker;
grant update (intentos, codigo, ultima_vez_en, reenviada_en, cerrada_en, cierre) on entregas_agotadas to crm_worker;
-- Cuándo falló una entrega externa.
grant select (actualizada_en) on entregas to crm_worker;
