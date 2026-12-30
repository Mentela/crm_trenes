-- Las circulaciones y sus transiciones (REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001; T2-05). Técnico 9.2.1 inc. 1 y 3: las
-- tres líneas usan el mismo proceso y cada circulación se puede seguir paso a paso.
--
--   - `circulaciones`: el tren programado. No cambia.
--   - `transiciones_de_circulacion`: cada paso de la máquina de estados, con quién, cuándo y desde qué fuente. El estado
--     de una circulación es el de su última transición: no se guarda aparte, así que no puede decir otra cosa.
--
-- Tampoco se guarda si un hecho es de BCyL, propio o está pendiente de la toma de posesión (contrato 5.5.2): sale de
-- comparar `hora_del_hecho` con la fila de la línea en `tomas_de_posesion`, cada vez que se lee. Así, fijar la hora o
-- cambiarla no toca ninguna de estas filas, y ninguna queda con una marca vieja. La circulación es de quien sea su primer
-- hecho, el de `orden` 2, y no el de hora más temprana: una hora corrida en otro paso no la cambia de dueño.
--
-- Las dos tablas solo se agregan. Se conservan todo el plazo (técnico 9.2.5), sin fecha de conservación propia.

-- Una hora de la toma de posesión que todavía no pasó no se carga. Quien confirma lo hace después de cargarla, así que
-- con esto alcanza. Valida también las filas que haya: la tabla está vacía mientras sus rutas no se monten, así que esta
-- migración va antes que T2-89 y T2-90.
alter table pedidos_de_toma_de_posesion
  add constraint la_toma_ya_paso check (toma_de_posesion <= cargado_en);

create table circulaciones (
  id text primary key check (id ~ '^cir_[0-9a-f-]{36}$'),
  -- El orden de carga, para el listado: el id es al azar.
  orden bigint generated always as identity unique,
  -- La concesionaria, que la programó.
  empresa_id text not null check (empresa_id <> ''),
  -- La empresa que corre el tren: un operador solo ve e informa las suyas (contrato 7.2.10.2).
  operador_empresa_id text not null check (operador_empresa_id ~ '^[a-z0-9][a-z0-9-]*$'),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  -- El ramal de donde sale.
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  tren text not null check (tren ~ '^[A-Za-z0-9][A-Za-z0-9 ./-]{0,39}$'),
  salida_programada timestamptz not null,
  programada_por text not null check (programada_por ~ '\S'),
  programada_en timestamptz not null,
  unique (id, empresa_id, operador_empresa_id, linea, ramal)
);

create index circulaciones_por_alcance on circulaciones (empresa_id, linea, ramal);
create index circulaciones_por_operador on circulaciones (operador_empresa_id, linea, ramal);

create table transiciones_de_circulacion (
  id text primary key check (id ~ '^trc_[0-9a-f-]{36}$'),
  circulacion_id text not null,
  -- El alcance de su circulación, siempre el mismo (clave foránea).
  empresa_id text not null,
  operador_empresa_id text not null,
  linea text not null,
  ramal text not null,
  -- 1 la programación; cada paso suma uno.
  orden integer not null check (orden >= 1),
  orden_anterior integer generated always as (nullif(orden - 1, 0)) stored,
  desde text,
  hacia text not null,
  -- Sale del canal por el que llegó, nunca de lo que dice quien informa.
  fuente text not null check (fuente in ('stc', 'operador', 'cct', 'carga_manual')),
  informada_por text not null check (informada_por ~ '\S'),
  -- REQ-TRA-036: la hora de origen (cuándo pasó, según quien informa) y la de recepción (cuándo se cargó).
  hora_del_hecho timestamptz not null,
  hora_de_recepcion timestamptz not null,
  motivo text check (motivo ~ '\S' and length(motivo) <= 1000),
  constraint alcance_de_su_circulacion foreign key (circulacion_id, empresa_id, operador_empresa_id, linea, ramal)
    references circulaciones (id, empresa_id, operador_empresa_id, linea, ramal),
  unique (circulacion_id, orden),
  unique (circulacion_id, orden, hacia),
  -- Cada paso sale del estado en que quedó el anterior.
  constraint sigue_a_la_anterior foreign key (circulacion_id, orden_anterior, desde)
    references transiciones_de_circulacion (circulacion_id, orden, hacia),
  -- La máquina de estados (REQ-TRA-004), igual que `TRANSICIONES` en el dominio.
  constraint transicion_permitida check (
    case when orden = 1 then desde is null and hacia = 'programada' and fuente = 'cct'
    else desde is not null and fuente <> 'cct' and (desde, hacia) in (
      ('programada', 'alistada'),
      ('alistada', 'lista_para_partir'),
      ('lista_para_partir', 'con_auv'),
      ('con_auv', 'en_marcha'),
      ('en_marcha', 'arribada'),
      ('arribada', 'cerrada'),
      ('programada', 'cancelada'),
      ('alistada', 'cancelada'),
      ('lista_para_partir', 'cancelada'),
      ('con_auv', 'cancelada')
    ) end
  ),
  -- Separación de funciones: esos pasos son del STC o del control de tráfico, nunca de un operador.
  constraint el_operador_no_controla check (
    fuente <> 'operador' or hacia not in ('con_auv', 'en_marcha', 'cerrada', 'cancelada')
  ),
  constraint cancelacion_con_motivo check (hacia <> 'cancelada' or fuente = 'stc' or motivo is not null)
);

-- T1-503: un motivo de la operación no está para nombrar a una persona. Queda en claro acá, en la auditoría y en la
-- exportación, y la ayuda del campo pide no escribir nombres. El comentario no empieza con `reservado`: esa palabra
-- sacaría la columna de una exportación en la que la auditoría lo muestra igual.
comment on column transiciones_de_circulacion.motivo is
  'en claro: motivo de la operación; la ayuda del campo pide no escribir datos de personas (Ley 25.326)';

create index transiciones_por_alcance on transiciones_de_circulacion (empresa_id, linea, ramal);
-- Los hechos de una línea por su hora: al cambiar la toma de posesión se busca si queda alguno propio antes.
create index transiciones_por_hora_del_hecho on transiciones_de_circulacion (linea, hora_del_hecho);

-- Una circulación nace programada: sin su primera transición no tendría estado.
create function trafico.circulacion_nace_programada() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from trafico.transiciones_de_circulacion t where t.circulacion_id = new.id and t.orden = 1) then
    raise exception 'trafico.%: la circulación % no tiene su programación', tg_table_name, new.id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create constraint trigger nace_programada after insert on circulaciones
  deferrable initially deferred
  for each row execute function trafico.circulacion_nace_programada();

create trigger rechazar_cambio before update on circulaciones
  for each row execute function trafico.rechazar_cambio();
create trigger rechazar_borrado before delete on circulaciones
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on circulaciones
  for each statement execute function trafico.rechazar_borrado();
create trigger rechazar_cambio before update on transiciones_de_circulacion
  for each row execute function trafico.rechazar_cambio();
create trigger rechazar_borrado before delete on transiciones_de_circulacion
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on transiciones_de_circulacion
  for each statement execute function trafico.rechazar_borrado();

-- ADR 0011: la aplicación solo agrega.
select plataforma.otorgar_a_app('circulaciones', array['select', 'insert']);
select plataforma.otorgar_a_app('transiciones_de_circulacion', array['select', 'insert']);
