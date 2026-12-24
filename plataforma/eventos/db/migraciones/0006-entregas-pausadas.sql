-- Estados de una entrega que espera porque pausaron su suscripción (T1-437; REQ-PLA-004; Ley 25.326, art. 9 y 11).
--  * `pausada`: espera a que se reactive la suscripción. No es `retenida`, que además exige que la marca de la base diga
--    `produccion`: una pausada sale también en una base sin marca.
--  * `reanudada`: estuvo pausada y volvió a la cola con un trabajo nuevo. La distingue de `pendiente` para que el trabajo
--    anterior a la pausa, si quedó vivo, no envíe por segunda vez.
-- Son estados y no una columna, como en la 0005: sobreviven a un reinicio y a crm_worker le alcanzan los permisos de la
-- 0003. Solo cambia el control de la columna: no toca ninguna fila.
alter table entregas
  drop constraint entregas_estado_check,
  add constraint entregas_estado_check
    check (estado in ('pendiente', 'entregada', 'fallida', 'retenida', 'reencolada', 'no_realizada', 'pausada',
      'reanudada'));
