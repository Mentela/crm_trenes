-- El motivo y el registro de una corrección que confirma una persona (T1-442; REQ-RED-001 y REQ-SUC-016; circular 5, C62; contrato 24.3.3;
-- Ley 25.326). La primera es la de los sucesos registrados antes de cargar la red (`src/aplicacion/revisionDeUbicaciones.ts`).
-- Es texto libre y puede nombrar a una persona: va a `textos_de_la_auditoria` (0033) y el registro auditado lleva su id.
--
-- 1. Solo suma un `tipo` a los que admite la tabla: la lista nueva contiene a la anterior, así que ninguna fila cambia. La
-- dueña, los permisos de `crm_app` y los triggers que la hacen inalterable siguen siendo los de la 0033. No corrige ningún
-- suceso: eso lo hace una persona, después de ver cuáles cambian.
-- 2. `correcciones_de_ubicacion`: qué decía el suceso antes, qué dice ahora y desde cuándo. Sale en el expediente también sin
-- los datos reservados (contrato 7.6.4.2; técnico 8.4.2): uno que se entrega después de corregir explica por qué no dice lo
-- mismo que uno entregado antes. No lleva el motivo, que es reservado, ni quién corrigió, que está en la auditoría. Nace
-- vacía. La escribe la confirmación, en la misma transacción que el cambio.

alter table textos_de_la_auditoria
  drop constraint textos_de_la_auditoria_tipo_check,
  add constraint textos_de_la_auditoria_tipo_check check (tipo in ('valor_anterior', 'acceso', 'motivo_de_correccion'));

comment on column textos_de_la_auditoria.tipo is
  '`valor_anterior`: lo que decía un texto antes de una edición; `acceso`: la autoridad y el motivo de un pedido o de una lectura de datos reservados; `motivo_de_correccion`: por qué se corrigió un dato del suceso.';
comment on column textos_de_la_auditoria.texto is
  'reservado: texto libre, puede nombrar a una persona (Ley 25.326). Ninguna ruta de consulta lo muestra; el valor anterior y el motivo de una corrección salen en el expediente con incluirReservados.';

create table correcciones_de_ubicacion (
  id text primary key check (id ~ '^cdu_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- La 1 es la del alta: una corrección deja la 2 o una posterior.
  version integer not null check (version > 1),
  fuera_de_la_concesion_anterior boolean not null,
  fuera_de_la_concesion_nueva boolean not null,
  tramo_anterior text check (btrim(tramo_anterior) <> ''),
  tramo_nuevo text check (btrim(tramo_nuevo) <> ''),
  corregido_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint una_correccion_por_version unique (suceso_id, version),
  -- La misma regla que el suceso (0005): fuera de la concesión no hay tramo.
  constraint correccion_con_tramo_solo_dentro check (
    (not fuera_de_la_concesion_anterior or tramo_anterior is null)
    and (not fuera_de_la_concesion_nueva or tramo_nuevo is null)),
  constraint correccion_que_cambia_algo check (
    (fuera_de_la_concesion_anterior, tramo_anterior) is distinct from (fuera_de_la_concesion_nueva, tramo_nuevo))
);

comment on table correcciones_de_ubicacion is
  'Qué cambió cada corrección de la ubicación de un suceso, para que su expediente lo diga. Sin datos personales.';
comment on column correcciones_de_ubicacion.id is 'Id de la corrección.';
comment on column correcciones_de_ubicacion.suceso_id is 'El suceso corregido: la corrección se autoriza por él.';
comment on column correcciones_de_ubicacion.version is 'La versión con la que quedó el suceso después de corregirlo.';
comment on column correcciones_de_ubicacion.fuera_de_la_concesion_anterior is
  'Si el suceso estaba marcado fuera de la concesión antes de corregirlo.';
comment on column correcciones_de_ubicacion.fuera_de_la_concesion_nueva is
  'Si quedó marcado fuera de la concesión.';
comment on column correcciones_de_ubicacion.tramo_anterior is
  'El tramo concesionado que tenía el suceso; nulo si estaba marcado fuera de la concesión.';
comment on column correcciones_de_ubicacion.tramo_nuevo is
  'El tramo concesionado que contiene la ubicación a la fecha del suceso, según la red al corregirlo.';
comment on column correcciones_de_ubicacion.corregido_en is
  'Cuándo se corrigió: la hora de la transacción, la misma que `actualizado_en` del suceso en esa versión.';
comment on column correcciones_de_ubicacion.conservar_hasta is
  'Hasta cuándo se conserva: la del suceso al corregirlo; solo se extiende.';

create trigger rechazar_borrado before delete on correcciones_de_ubicacion
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on correcciones_de_ubicacion
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on correcciones_de_ubicacion
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on correcciones_de_ubicacion
  for each row execute function sucesos.rechazar_cambio();
-- La aplicación agrega y lee; ni siquiera extiende la conservación, que queda para la dueña del esquema.
select plataforma.otorgar_a_app('sucesos.correcciones_de_ubicacion'::regclass, array['select', 'insert']);
