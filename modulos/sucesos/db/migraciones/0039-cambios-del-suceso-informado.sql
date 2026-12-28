-- Qué cambió de un suceso desde que se informó (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3; Ley 25.326,
-- arts. 4 y 10). Sale en el expediente también sin los datos reservados: uno que se entrega después de un cambio dice por qué
-- no coincide con lo que se informó. La escribe `src/aplicacion/cambiosDelInformado.ts`, en la misma transacción que el
-- cambio; qué campo lleva valores lo decide `src/dominio/cambiosDelInformado.ts`.
--
-- Nace vacía. Lo que se cambió antes de esta migración no se puede reconstruir acá: el valor anterior quedó solo en la
-- auditoría, que es de otro esquema. El manifiesto de la exportación lo dice.

create table cambios_del_suceso_informado (
  id text primary key check (id ~ '^csi_[0-9a-f-]{36}$'),
  suceso_id text not null references sucesos (id),
  -- La 1 es la del alta y la 2, como mínimo, la de informarlo.
  version integer not null check (version > 1),
  campo text not null check (btrim(campo) <> ''),
  con_valores boolean not null,
  valor_anterior text,
  valor_nuevo text,
  cambiado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_cambio_por_campo_y_version unique (suceso_id, version, campo),
  -- La misma lista que `CON_VALORES`: lo que se reserva o escribe una persona no entra acá con su valor, aunque el código falle.
  constraint valores_solo_de_lo_publico check (
    case when con_valores then campo in ('linea', 'ramal', 'km', 'fuera_de_la_concesion', 'tramo_id', 'estado', 'clase',
      'categoria', 'subtipo', 'gravedad', 'registro', 'no_conformidad', 'hora_suceso', 'hora_conocimiento', 'con_terceros',
      'victimas_fatales', 'heridos_graves', 'heridos_leves', 'interrumpe', 'afecta_via_principal', 'incendio', 'derrame',
      'dano_ambiental', 'danos_via_m', 'acceso_vehicular', 'no_aplica[].dato', 'datos_faltantes',
      'motivos_de_hecho_relevante', 'inicio_trabajos', 'normalizado_en', 'cerrado_en')
      and valor_anterior is distinct from valor_nuevo
    else valor_anterior is null and valor_nuevo is null end)
);

comment on table cambios_del_suceso_informado is
  'Cada dato de un suceso que cambió desde que se informó, para que su expediente lo diga. Sin datos personales, sin el motivo y sin quién.';
comment on column cambios_del_suceso_informado.id is 'Id del cambio.';
comment on column cambios_del_suceso_informado.suceso_id is 'El suceso que cambió: el cambio se autoriza por él.';
comment on column cambios_del_suceso_informado.version is 'La versión con la que quedó el suceso después del cambio.';
comment on column cambios_del_suceso_informado.campo is
  'Qué dato cambió: la columna de `sucesos` (con `[].dato` y `[].fundamento` en `no_aplica`), o `conductor` y `jefe_tren`, que se guardan aparte.';
comment on column cambios_del_suceso_informado.con_valores is
  'Falso si el dato es reservado o lo escribe una persona: cambió, y los valores no se muestran. Verdadero con un valor nulo: no tenía dato, o se borró.';
comment on column cambios_del_suceso_informado.valor_anterior is
  'Lo que decía antes del cambio, como texto; una lista, en JSON.';
comment on column cambios_del_suceso_informado.valor_nuevo is 'Lo que quedó diciendo, igual que `valor_anterior`.';
comment on column cambios_del_suceso_informado.cambiado_en is
  'Cuándo cambió: la hora de la transacción, la misma que `actualizado_en` del suceso en esa versión.';
comment on column cambios_del_suceso_informado.conservar_hasta is
  'Hasta cuándo se conserva: la del suceso al cambiar; solo se extiende.';

create trigger rechazar_borrado before delete on cambios_del_suceso_informado
  for each row execute function sucesos.rechazar_borrado();
create trigger rechazar_truncate before truncate on cambios_del_suceso_informado
  for each statement execute function sucesos.rechazar_borrado();
create trigger conservacion_no_se_acorta before update of conservar_hasta on cambios_del_suceso_informado
  for each row execute function sucesos.conservacion_no_se_acorta();
create trigger rechazar_cambio before update on cambios_del_suceso_informado
  for each row execute function sucesos.rechazar_cambio();
-- La aplicación agrega y lee, y nada más.
select plataforma.otorgar_a_app('sucesos.cambios_del_suceso_informado'::regclass, array['select', 'insert']);
