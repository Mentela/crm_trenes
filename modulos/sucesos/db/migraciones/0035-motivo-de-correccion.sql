-- El motivo de una corrección que confirma una persona (T1-442; REQ-RED-001 y REQ-SUC-016; circular 5, C62; contrato 24.3.3;
-- Ley 25.326). La primera es la de los sucesos registrados antes de cargar la red (`src/aplicacion/revisionDeUbicaciones.ts`).
-- Es texto libre y puede nombrar a una persona: va a `textos_de_la_auditoria` (0033) y el registro auditado lleva su id.
--
-- Solo suma un `tipo` a los que admite la tabla: la lista nueva contiene a la anterior, así que ninguna fila cambia. La
-- dueña, los permisos de `crm_app` y los triggers que la hacen inalterable siguen siendo los de la 0033. No corrige ningún
-- suceso: eso lo hace una persona, después de ver cuáles cambian.

alter table textos_de_la_auditoria
  drop constraint textos_de_la_auditoria_tipo_check,
  add constraint textos_de_la_auditoria_tipo_check check (tipo in ('valor_anterior', 'acceso', 'motivo_de_correccion'));

comment on column textos_de_la_auditoria.tipo is
  '`valor_anterior`: lo que decía un texto antes de una edición; `acceso`: la autoridad y el motivo de un pedido o de una lectura de datos reservados; `motivo_de_correccion`: por qué se corrigió un dato del suceso.';
comment on column textos_de_la_auditoria.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326). Ninguna ruta de consulta lo muestra; el valor anterior y el motivo de una corrección salen en el expediente con incluirReservados.';
