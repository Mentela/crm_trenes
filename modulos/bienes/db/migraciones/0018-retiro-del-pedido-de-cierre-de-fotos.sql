-- Quien pidió el cierre manual de fotos perdidas puede retirar su pedido mientras esté abierto (T1-417; REQ-BIE-005;
-- contrato 6.3.5). El pliego no lo prevé: la regla es del sistema (plan/decisiones.md, 2026-12-24).
--
-- `retirado` es otro estado final de un pedido abierto, sin respuesta: lo pone la misma persona que pidió, con su motivo.
-- No cambia ninguna foto y las libera: `foto_en_un_solo_pedido_abierto` mira solo los pedidos `abierto`.
--
-- Las columnas nuevas nacen nulas y ninguna fila se reescribe: las restricciones valen para los pedidos que ya están.
-- Los permisos de la 0017 (`select`, `insert` y `update` para crm_app) quedan como están.

alter table pedidos_de_cierre_de_fotos
  add column retirado_por text,
  add column retirado_en timestamptz,
  add column motivo_del_retiro text check (motivo_del_retiro ~ '\S' and length(motivo_del_retiro) <= 1000),
  drop constraint estado_conocido,
  drop constraint respuesta_completa,
  add constraint estado_conocido check (estado in ('abierto', 'confirmado', 'rechazado', 'retirado')),
  add constraint respuesta_completa check (
    num_nulls(respondido_por, respondido_en) = case when estado in ('confirmado', 'rechazado') then 0 else 2 end
    and (motivo_del_rechazo is not null) = (estado = 'rechazado')
  ),
  add constraint retiro_completo check (
    num_nulls(retirado_por, retirado_en, motivo_del_retiro) = case when estado = 'retirado' then 0 else 3 end
  ),
  -- La misma comparación que `responde_otra_persona`: quien no puede responder es quien puede retirar.
  add constraint retira_quien_pidio check (
    retirado_por is null or lower(btrim(retirado_por)) = lower(btrim(pedido_por))
  );

-- La misma función de la 0017, con el retiro en el mensaje: un pedido abierto cambia una sola vez, a un estado final.
create or replace function bienes.pedido_de_cierre_se_responde() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'abierto' or new.estado = 'abierto'
     or (new.id, new.empresa_id, new.linea, new.motivo, new.cantidad, new.pedido_por, new.pedido_en)
        is distinct from
        (old.id, old.empresa_id, old.linea, old.motivo, old.cantidad, old.pedido_por, old.pedido_en) then
    raise exception 'bienes.%: un pedido de cierre solo se confirma, se rechaza o se retira, una vez', tg_table_name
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
