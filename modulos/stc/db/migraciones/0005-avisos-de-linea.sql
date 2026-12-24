-- Avisos de una línea que no puede operar con su sistema conectado (REQ-STC-002, T1-387): la que tiene vencida la
-- licencia o el contrato (contrato 7.7.2), y la que llega a la TdP con el simulador, sin sistema o con uno cuya licencia
-- o contrato no está vigente (contrato 5.2.1 inc. 7; anexo IV 5.5). La tabla es nueva: los avisos ya
-- emitidos (`avisos_de_licencia`, a 90 y 30 días) no se tocan.
--
-- Dos clases de aviso, cada una con su clave para no repetirlo, tampoco con dos corridas a la vez:
-- - con `umbral_dias` (30 o 7 días antes de la TdP): uno por línea, fecha límite y umbral. Si la TdP cambia, avisa de nuevo;
-- - sin umbral: uno por línea y día hábil, mientras la línea siga así.

create table avisos_de_linea (
  id text primary key check (id ~ '^avs_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Sin la lista de líneas: salen de la configuración de la concesión, y una que falte acá no puede frenar los avisos.
  linea text not null check (linea <> ''),
  motivo text not null check (motivo in ('instrumento-vencido', 'instrumento-no-vigente', 'sin-sistema', 'simulador')),
  -- El sistema del instrumento vencido, el que no tiene uno vigente o el simulador; nulo si la línea no tiene ninguno.
  sistema_id text references sistemas_conectados (id),
  instrumento_referencia text,
  -- Último día del plazo: el de vigencia del instrumento, o el anterior a la TdP.
  vence_el date not null,
  umbral_dias integer check (umbral_dias in (30, 7)),
  -- Fecha civil argentina en que se emitió.
  dia date not null,
  avisado_en timestamptz not null default now(),
  -- Contrato 24.3.3: la del sistema que lo originó. Sin sistema no hay de dónde tomarla y queda nula: se conserva sin
  -- fecha límite (la base no deja borrar ningún aviso).
  conservar_hasta date,
  constraint datos_segun_el_motivo check (
    case
      when motivo = 'instrumento-vencido'
        then num_nulls(sistema_id, instrumento_referencia, conservar_hasta) = 0 and umbral_dias is null
      when motivo in ('simulador', 'instrumento-no-vigente')
        then num_nulls(sistema_id, conservar_hasta) = 0 and instrumento_referencia is null
      else num_nonnulls(sistema_id, instrumento_referencia, conservar_hasta) = 0
    end
  )
);

create unique index un_aviso_por_umbral_antes_de_la_tdp on avisos_de_linea (empresa_id, linea, vence_el, umbral_dias)
  where umbral_dias is not null;
create unique index un_aviso_por_dia on avisos_de_linea (empresa_id, linea, dia) where umbral_dias is null;
create index avisos_de_linea_por_alcance on avisos_de_linea (empresa_id, linea);

create trigger rechazar_borrado before delete on avisos_de_linea
  for each row execute function stc.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_de_linea
  for each statement execute function stc.rechazar_borrado();
create trigger rechazar_cambio before update on avisos_de_linea
  for each row execute function stc.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) los lee y los agrega; no los cambia ni los borra.
select plataforma.otorgar_a_app('avisos_de_linea', array['select', 'insert']);
