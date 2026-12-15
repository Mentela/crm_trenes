-- La tarea de los relojes de 24 h del suceso (T1-171; técnico 8.3.1, contrato 7.6.4.1 y 24.3.1) lee los relojes
-- abiertos en lotes con cursor por (vence, id): el índice parcial de 0009, solo por `vence`, no sirve al cursor ni al
-- orden por id. Este lo reemplaza, con el mismo predicado. Que el reloj no tenga ya la alerta del estado que le toca lo
-- responde el índice único (reloj_id, estado) de `alertas_de_reloj_del_suceso`.

create index relojes_de_24_horas_por_cursor on relojes_del_suceso (vence, id)
  where cumplido_en is null and descartado_en is null
    and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante');

drop index relojes_del_suceso_de_24_horas;
