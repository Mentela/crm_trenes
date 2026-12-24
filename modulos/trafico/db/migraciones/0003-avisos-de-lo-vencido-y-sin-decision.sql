-- El reloj de la comunicación del sistema de tráfico avisa también lo vencido y la línea sin decisión (REQ-TRA-002;
-- T1-388). Contrato 5.2.1 inc. 7 y 5.2.2 inc. 2; PBCG 3.2.11.
--
-- Un aviso puede no tener decisión (`decision_id` nulo: la línea no cargó nada) y dice qué falta. El de un hito vencido
-- no tiene umbral y lleva el día hábil en que se avisó (`avisado_el`).
--
-- No toca los avisos ya emitidos: sus filas quedan como estaban, con `falta` y `avisado_el` nulos.

alter table avisos_de_comunicacion
  alter column decision_id drop not null,
  alter column umbral_dias drop not null,
  add column falta text check (falta in ('decision', 'comunicacion')),
  add column avisado_el date,
  -- O avisa antes, con su umbral, o avisa lo vencido, con su día.
  add constraint por_vencer_o_vencido check ((umbral_dias is null) = (avisado_el is not null)),
  add constraint vencido_despues_del_plazo check (avisado_el > vence_el),
  -- Solo un aviso de antes de esta migración puede no decir qué falta: tiene umbral y decisión.
  add constraint dice_que_falta check (falta is not null or (umbral_dias is not null and decision_id is not null)),
  add constraint sin_decision_falta_la_decision check (decision_id is not null or falta = 'decision'),
  -- La unicidad pasa de la decisión a la línea: una decisión que cambia de línea no deja callada a la línea nueva, y
  -- cargar la decisión no repite el aviso que la línea ya tuvo.
  drop constraint un_aviso_por_umbral;

-- La regla de los avisos ya emitidos sigue para ellos: por decisión.
create unique index un_aviso_por_umbral on avisos_de_comunicacion (decision_id, hito, umbral_dias, vence_el)
  where falta is null;

-- Cada umbral avisa una vez por línea; si cambian las fechas, el hito nuevo vuelve a avisar.
create unique index un_aviso_por_umbral_y_linea
  on avisos_de_comunicacion (empresa_id, linea, hito, umbral_dias, vence_el)
  where falta is not null and umbral_dias is not null;

-- Lo vencido avisa una vez por día y por hito, aunque la tarea corra dos veces, también a la vez.
create unique index un_aviso_vencido_por_dia on avisos_de_comunicacion (empresa_id, linea, hito, avisado_el)
  where avisado_el is not null;
