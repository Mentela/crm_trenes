-- Cumplimiento del reloj a validar (T1-172, revisión de la PR #384; REQ-SUC-006; contrato 24.3.1). Reglas en
-- `src/dominio/comunicaciones.ts` (`cumplimientoDelEnvio`); casos de uso en `src/aplicacion/comunicaciones.ts`.
--
-- Un envío retroactivo con la evidencia de cada destino no prueba por sí solo la hora declarada: la evidencia puede
-- haberse subido hoy. El reloj queda «a validar» por otro usuario, ni cumplido ni vencido, y se muestra aparte:
-- - `relojes_del_suceso.a_validar_en`: la hora declarada del envío pendiente de validar. Mientras está, `cumplido_en`
--   guarda el cumplimiento comprobado (la hora del registro), así el reloj no sigue corriendo ni alerta como vencido.
-- - `cumplimientos_de_reloj.motivo` suma `envio_retroactivo_a_validar` (en el envío) y `constancia_asociada_a_validar`
--   (cuando una constancia posterior completa la de todos los destinos). `constancia_asociada` queda para las filas
--   anteriores.

alter table relojes_del_suceso add column a_validar_en timestamptz;

comment on column relojes_del_suceso.a_validar_en is
  'Hora declarada de un envío retroactivo con constancia, a validar por otro usuario (T1-172; contrato 24.3.1)';

-- Solo un reloj cumplido puede estar a validar: el cumplimiento comprobado es la hora del registro.
alter table relojes_del_suceso add constraint a_validar_con_cumplimiento
  check (a_validar_en is null or cumplido_en is not null);

alter table cumplimientos_de_reloj drop constraint cumplimientos_de_reloj_motivo_check;
alter table cumplimientos_de_reloj add constraint cumplimientos_de_reloj_motivo_check
  check (motivo in ('envio', 'envio_retroactivo_sin_constancia', 'constancia_asociada', 'envio_retroactivo_a_validar',
    'constancia_asociada_a_validar'));
