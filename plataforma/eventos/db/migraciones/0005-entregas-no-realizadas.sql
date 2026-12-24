-- Estados nuevos de una entrega, según la marca de la base (T1-408; REQ-PLA-003). El motivo queda en `ultimo_error`.
--  * `no_realizada`: no se envía porque la base es de pruebas. Es final. No es `fallida`, que es la que se intentó sin
--    éxito.
--  * `retenida`: no se sabe si la base es de pruebas. Espera a que la marca diga `produccion`.
--  * `reencolada`: estuvo retenida y volvió a la cola. Es un estado y no una columna para que sobreviva a un reinicio
--    sin darle a crm_worker más permisos: los de la 0003 alcanzan.
-- Solo cambia el control de la columna: no toca ninguna fila.
alter table entregas
  drop constraint entregas_estado_check,
  add constraint entregas_estado_check
    check (estado in ('pendiente', 'entregada', 'fallida', 'retenida', 'reencolada', 'no_realizada'));
