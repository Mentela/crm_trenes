-- Los textos que una persona reserva a mano al emitir el registro semestral para la CNRT (T1-494; REQ-SUC-014; técnico
-- 8.4.1; Ley 25.326, arts. 4 y 10). El filtro de personas solo reconoce a las cargadas en el suceso: una causa o una
-- medida que nombra a otra la tapa quien presenta, con un motivo. Reglas en `src/dominio/reservasAMano.ts`; lo escribe
-- `src/aplicacion/reservasAMano.ts`, en la misma transacción que la emisión y su auditoría.
--
-- 1. Suma dos `tipo` a los que admite `textos_de_la_auditoria` (0033): el motivo de una reserva y el de asentar el envío de un
-- documento que lleva en claro lo reservado son texto libre, pueden nombrar a la persona y van ahí. La lista nueva contiene a la anterior, así que ninguna fila cambia. La dueña, los permisos de `crm_app` y los
-- triggers que hacen inalterable la tabla siguen siendo los de la 0033.
-- 2. `reservas_a_mano`: qué texto se reservó en cada documento, quién y cuándo. Toda la tabla es reservada: dice quién fue, y
-- con la huella del texto se puede probar un nombre. Lo que ve la CNRT está en `documentos_a_la_cnrt.textos_reservados`.
--
-- Vale con datos cargados: la tabla nace vacía y los documentos ya emitidos no se tocan. En ellos, un texto reservado sin
-- `aMano` lo tapó el filtro.

alter table textos_de_la_auditoria
  drop constraint textos_de_la_auditoria_tipo_check,
  add constraint textos_de_la_auditoria_tipo_check
    check (tipo in ('valor_anterior', 'acceso', 'motivo_de_correccion', 'fundamento_de_descarte', 'motivo_de_reserva',
      'motivo_de_envio_en_claro'));

comment on column textos_de_la_auditoria.tipo is
  '`valor_anterior`: lo que decía un texto antes de una edición; `acceso`: la autoridad y el motivo de un pedido o de una lectura de datos reservados; `motivo_de_correccion`: por qué se corrigió un dato del suceso; `fundamento_de_descarte`: por qué se descartó un hecho relevante; `motivo_de_reserva`: por qué se reservó a mano un texto en un documento para la CNRT, o por qué volvió a salir; `motivo_de_envio_en_claro`: por qué se registró el envío de un documento que lleva en claro un texto reservado a mano.';

create table reservas_a_mano (
  id text primary key check (id ~ '^rma_[0-9a-f-]{36}$'),
  -- El orden en que se guardaron: de un mismo texto vale la última decisión.
  orden bigint generated always as identity unique,
  documento_id text not null references documentos_a_la_cnrt (id),
  suceso_id text not null references sucesos (id),
  campo text not null check (campo in ('causas', 'medidas')),
  -- De dónde salió el texto: la medida, o el informe de investigación que lleva la causa.
  medida_id text,
  informe_id text,
  version_del_texto integer not null check (version_del_texto > 0),
  -- SHA-256 del texto en UTF-8: una causa no tiene id propio, así se sabe cuál del informe es sin copiarla ni usar su lugar.
  huella_del_texto text not null check (huella_del_texto ~ '^[0-9a-f]{64}$'),
  -- Falso: salió «[reservado] a mano». Verdadero: un documento anterior lo reservaba y en este vuelve a salir.
  en_claro boolean not null,
  motivo_id text not null unique references textos_de_la_auditoria (id),
  reservado_por text not null check (btrim(reservado_por) <> ''),
  reservado_en timestamptz not null,
  conservar_hasta date not null,
  constraint origen_del_texto check (
    (campo = 'medidas' and medida_id is not null and informe_id is null)
    or (campo = 'causas' and informe_id is not null and medida_id is null)),
  constraint medida_reservada foreign key (medida_id, suceso_id) references medidas_del_suceso (id, suceso_id),
  constraint informe_con_la_causa foreign key (informe_id, suceso_id)
    references informes_de_investigacion (id, suceso_id),
  constraint una_decision_por_texto
    unique nulls not distinct (documento_id, medida_id, informe_id, huella_del_texto)
);

create index reservas_a_mano_por_suceso on reservas_a_mano (suceso_id);

comment on table reservas_a_mano is
  'reservado: qué texto se reservó a mano en un documento para la CNRT, quién y cuándo (Ley 25.326). El motivo está en `textos_de_la_auditoria`.';

create trigger rechazar_borrado before delete on reservas_a_mano
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on reservas_a_mano
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on reservas_a_mano
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on reservas_a_mano
  for each row execute function sucesos.rechazar_cambio();
-- La aplicación agrega y lee, y nada más.
select plataforma.otorgar_a_app('sucesos.reservas_a_mano'::regclass, array['select', 'insert']);
