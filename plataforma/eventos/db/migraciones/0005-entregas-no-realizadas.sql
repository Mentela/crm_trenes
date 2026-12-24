-- Estado nuevo de una entrega: `no_realizada`, la que el despachador no intenta porque la base es de pruebas o no se
-- sabe si lo es (T1-408; REQ-PLA-003). El motivo queda en `ultimo_error`. No es `fallida`, que es la que se intentó sin
-- éxito. Solo cambia el control de la columna: no toca ninguna fila. Los permisos de crm_worker (0003) alcanzan.
alter table entregas
  drop constraint entregas_estado_check,
  add constraint entregas_estado_check check (estado in ('pendiente', 'entregada', 'fallida', 'no_realizada'));
