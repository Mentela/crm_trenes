-- El fundamento con que se descarta un hecho relevante (T1-532; REQ-SUC-006; contrato 24.3.1 y 24.3.3; Ley 25.326, arts. 4 y
-- 10; técnico 9.2.6). Es texto libre y puede nombrar a una persona. Va a `textos_de_la_auditoria` (0033), que no se cambia ni
-- se borra, y el registro auditado lleva su id. Lo guarda `src/aplicacion/hechoRelevante.ts`, en la misma transacción.
--
-- 1. Solo suma un `tipo` a los que admite la tabla: la lista nueva contiene a la anterior, así que ninguna fila cambia. La
-- dueña, los permisos de `crm_app` y los triggers que la hacen inalterable siguen siendo los de la 0033.
-- 2. Marca `reservado` las dos columnas donde el fundamento ya estaba, la del suceso y la del reloj: sin los datos reservados
-- no salen en ninguna exportación.
--
-- No copia los fundamentos de los descartes anteriores ni toca su registro de auditoría, que es inalterable: siguen en el
-- suceso y en el reloj.

alter table textos_de_la_auditoria
  drop constraint textos_de_la_auditoria_tipo_check,
  add constraint textos_de_la_auditoria_tipo_check
    check (tipo in ('valor_anterior', 'acceso', 'motivo_de_correccion', 'fundamento_de_descarte'));

comment on column textos_de_la_auditoria.tipo is
  '`valor_anterior`: lo que decía un texto antes de una edición; `acceso`: la autoridad y el motivo de un pedido o de una lectura de datos reservados; `motivo_de_correccion`: por qué se corrigió un dato del suceso; `fundamento_de_descarte`: por qué se descartó un hecho relevante.';
comment on column textos_de_la_auditoria.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326). Ninguna ruta de consulta lo muestra; el valor anterior, el motivo de una corrección y el fundamento de un descarte salen en el expediente con incluirReservados.';
comment on column sucesos.descarte_de_hecho_relevante is
  'reservado: el fundamento con que se descartó el hecho relevante (contrato 24.3.1), texto libre que puede nombrar a una persona (Ley 25.326).';
comment on column relojes_del_suceso.fundamento_del_descarte is
  'reservado: el fundamento con que se descartó el reloj (contrato 24.3.1), texto libre que puede nombrar a una persona (Ley 25.326).';
comment on column huellas_de_la_auditoria.huellas is
  'El SHA-256 de cada archivo entregado, por su nombre; en el registro semestral, el de sus datos; en el descarte de un hecho relevante, el de su fundamento.';
