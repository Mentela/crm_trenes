-- Qué cambió de un suceso desde el alta (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3; Ley 25.326, arts. 4 y
-- 10). Sale en el expediente también sin los datos reservados: uno que se entrega después de un cambio dice por qué no
-- coincide con lo que se informó. Guarda todo cambio, sin mirar el estado: el envío a la autoridad se registra después de
-- hecho, con la hora declarada, y al cambiar un dato no se sabe si ya se había informado. La escribe
-- `src/aplicacion/cambiosDelSuceso.ts`, en la misma transacción que el cambio; qué campo lleva valores, y en qué columnas, lo
-- decide `src/dominio/cambiosDelSuceso.ts`.
--
-- Nace vacía. Lo que se cambió antes de esta migración no se puede reconstruir acá: el valor anterior quedó solo en la
-- auditoría, que es de otro esquema. El manifiesto de la exportación lo dice.

create table cambios_del_suceso (
  id text primary key check (id ~ '^cds_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- La 1 es la del alta, que no es un cambio.
  version integer not null check (version > 1),
  campo text not null check (btrim(campo) <> ''),
  con_valores boolean not null,
  valor_anterior text,
  valor_nuevo text,
  valor_anterior_reservado text,
  valor_nuevo_reservado text,
  cambiado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_cambio_por_campo_y_version unique (suceso_id, version, campo),
  -- La misma lista que `CON_VALORES`: lo que se reserva o escribe una persona no entra en una columna pública, aunque el código
  -- falle.
  constraint valores_solo_de_lo_publico check (
    case when con_valores then campo in ('linea', 'ramal', 'km', 'fuera_de_la_concesion', 'tramo_id', 'estado', 'clase',
      'categoria', 'subtipo', 'gravedad', 'registro', 'no_conformidad', 'hora_suceso', 'hora_conocimiento', 'con_terceros',
      'victimas_fatales', 'heridos_graves', 'heridos_leves', 'interrumpe', 'afecta_via_principal', 'incendio', 'derrame',
      'dano_ambiental', 'danos_via_m', 'acceso_vehicular', 'no_aplica[].dato', 'datos_faltantes',
      'motivos_de_hecho_relevante', 'inicio_trabajos', 'normalizado_en', 'cerrado_en')
      and valor_anterior is distinct from valor_nuevo
    else valor_anterior is null and valor_nuevo is null end),
  -- La misma lista que `CON_VALORES_RESERVADOS`: lo que ya tiene su tabla reservada tampoco entra en estas dos.
  constraint valores_reservados_solo_de_su_lista check (
    case when campo in ('tren', 'locomotora', 'origen', 'destino', 'clima', 'magnitud.vagones')
      then valor_anterior_reservado is distinct from valor_nuevo_reservado
    else valor_anterior_reservado is null and valor_nuevo_reservado is null end)
);

comment on table cambios_del_suceso is
  'Cada dato de un suceso que cambió desde el alta, para que su expediente lo diga. Sin el motivo y sin quién.';
comment on column cambios_del_suceso.id is 'Id del cambio.';
comment on column cambios_del_suceso.suceso_id is 'El suceso que cambió: el cambio se autoriza por él.';
comment on column cambios_del_suceso.version is 'La versión con la que quedó el suceso después del cambio.';
comment on column cambios_del_suceso.campo is
  'Qué dato cambió: la columna de `sucesos` (por partes en `magnitud` y `no_aplica`), o `conductor` y `jefe_tren`, que se guardan aparte.';
comment on column cambios_del_suceso.con_valores is
  'Falso si el dato es reservado o lo escribe una persona: cambió, y `valor_anterior` y `valor_nuevo` van nulos. Verdadero con un valor nulo: no tenía dato, o se borró.';
comment on column cambios_del_suceso.valor_anterior is
  'Lo que decía antes del cambio, como texto; una lista, en JSON.';
comment on column cambios_del_suceso.valor_nuevo is 'Lo que quedó diciendo, igual que `valor_anterior`.';
comment on column cambios_del_suceso.valor_anterior_reservado is
  'reservado: lo que decía antes un dato que se escribe a mano (tren, locomotora, origen, destino, clima o vagones); puede nombrar a una persona (Ley 25.326).';
comment on column cambios_del_suceso.valor_nuevo_reservado is
  'reservado: lo que quedó diciendo, igual que `valor_anterior_reservado` (Ley 25.326).';
comment on column cambios_del_suceso.cambiado_en is
  'Cuándo cambió: la hora de la transacción, la misma que `actualizado_en` del suceso en esa versión.';
comment on column cambios_del_suceso.conservar_hasta is
  'Hasta cuándo se conserva: la del suceso al cambiar; solo se extiende.';

create trigger rechazar_borrado before delete on cambios_del_suceso
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on cambios_del_suceso
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on cambios_del_suceso
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on cambios_del_suceso
  for each row execute function sucesos.rechazar_cambio();
-- La aplicación agrega y lee, y nada más.
select plataforma.otorgar_a_app('sucesos.cambios_del_suceso'::regclass, array['select', 'insert']);
