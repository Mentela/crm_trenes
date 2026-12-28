-- La salida para una foto pendiente que está en el almacén y no se puede asentar (T1-536; REQ-BIE-005; contrato 6.1.5 y
-- 6.3.5; ADR 0002). La conciliación la da por `fallida` sola, salvo que la guardada con la que comprueba el almacén se haya
-- perdido: entonces queda `pendiente` para siempre. Se cierra con el mismo pedido que las perdidas (0017), que ahora dice
-- también qué se encontró. No cambia ninguna fila: las de antes siguen valiendo, y lo que no dicen queda en null.
--
-- La foto termina `fallida`, como la deja la conciliación por estos mismos motivos: no hay un estado nuevo. El pedido
-- sigue sin confirmarse si alguna no quedó `fallida` (`pedido_de_cierre_se_responde`, 0017).

alter table fotos_de_pedido_de_cierre
  -- La versión que está en la clave y el SHA-256 de su contenido, recalculado. Sin huella, no se leyó.
  add column version_encontrada text check (btrim(version_encontrada) <> ''),
  add column huella_encontrada text check (huella_encontrada ~ '^[0-9a-f]{64}$'),
  drop constraint fotos_de_pedido_de_cierre_hallazgo_check,
  -- Los de `HALLAZGOS_DEL_CIERRE_DE_FOTOS` (dominio/cierreDeFotos.ts).
  add constraint hallazgo_conocido check (hallazgo in (
    'archivo-ausente', 'sin-retencion-compliance',
    'otra-huella', 'archivo-sin-huella', 'otro-tipo', 'informe-inicial-cerrado', 'bien-no-transferido'
  )),
  -- Si el archivo está, el pedido dice cuál. Las de antes de esta migración con `sin-retencion-compliance` no lo dicen.
  add constraint lo_encontrado check (case
    when hallazgo = 'archivo-ausente' then num_nonnulls(version_encontrada, huella_encontrada) = 0
    when hallazgo = 'sin-retencion-compliance' then huella_encontrada is null or version_encontrada is not null
    -- Uno más grande que el máximo no se lee: alcanza con la versión.
    when hallazgo in ('otra-huella', 'archivo-sin-huella') then version_encontrada is not null
    else num_nulls(version_encontrada, huella_encontrada) = 0
  end);

-- Ley 25.326 (T1-499): los motivos son texto libre. Desde esta migración la auditoría lleva su id en
-- `textos_de_la_auditoria`, como los del cierre de un PDF (0023), y no salen en una exportación sin datos reservados.
comment on column pedidos_de_cierre_de_fotos.motivo is
  'reservado: texto libre de quien pide el cierre; puede nombrar a una persona (Ley 25.326)';
comment on column pedidos_de_cierre_de_fotos.motivo_del_rechazo is
  'reservado: texto libre de quien rechaza el pedido; puede nombrar a una persona (Ley 25.326)';
comment on column pedidos_de_cierre_de_fotos.motivo_del_retiro is
  'reservado: texto libre de quien retira su pedido; puede nombrar a una persona (Ley 25.326)';
