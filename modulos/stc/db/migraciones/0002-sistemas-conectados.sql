-- Sistema conectado de cada línea y su licencia (REQ-STC-002). Contrato 5.2.1 inc. 7 y 7.7.2: en cada línea, el STC
-- de BCyL con licencias vigentes o un sistema alternativo con sus licencias; el simulador, solo fuera de producción.
-- PBCP Belgrano anexo 4: ninguna licencia del STC pasa al concesionario, así que se registra el instrumento (licencia
-- o contrato) con su referencia y su vigencia, y la fecha desde la que rige la configuración. Cada cambio queda en la
-- auditoría (lo escribe el caso de uso, en la misma transacción).
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y `linea`, con índice. El sistema conectado es de la
-- línea entera: no tiene ramal.
--
-- Conservación (contrato 24.3.3): ninguna tabla admite DELETE ni TRUNCATE y cada fila lleva `conservar_hasta`.

create table sistemas_conectados (
  id text primary key check (id ~ '^sco_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  tipo text not null check (tipo in ('stc_bcyl', 'alternativo', 'simulador')),
  nombre text not null check (btrim(nombre) <> '' and length(nombre) <= 200),
  instrumento_tipo text check (instrumento_tipo in ('licencia', 'contrato')),
  instrumento_referencia text check (btrim(instrumento_referencia) <> '' and length(instrumento_referencia) <= 200),
  instrumento_vigente_desde date,
  instrumento_vence_el date,
  rige_desde date not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  -- Contrato 7.7.2: un sistema real lleva su licencia o su contrato con su vigencia; el simulador, ninguno.
  constraint instrumento_segun_el_tipo check (
    case when tipo = 'simulador'
      then num_nulls(instrumento_tipo, instrumento_referencia, instrumento_vigente_desde, instrumento_vence_el) = 4
      else num_nonnulls(instrumento_tipo, instrumento_referencia, instrumento_vigente_desde, instrumento_vence_el) = 4
        and instrumento_vence_el > instrumento_vigente_desde
    end
  ),
  -- Un sistema conectado por línea y empresa: un cambio de sistema es una edición auditada.
  constraint un_sistema_por_linea unique (empresa_id, linea)
);

-- El índice por alcance (empresa, línea) es el de `un_sistema_por_linea`.

-- Cada aviso de vencimiento emitido (90 y 30 días): la constancia de que se avisó y la clave que evita repetirlo.
create table avisos_de_licencia (
  id text primary key check (id ~ '^avl_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  sistema_id text not null references sistemas_conectados (id),
  instrumento_referencia text not null,
  vence_el date not null,
  umbral_dias integer not null check (umbral_dias in (90, 30)),
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_aviso_por_umbral unique (sistema_id, instrumento_referencia, vence_el, umbral_dias)
);

create index avisos_de_licencia_por_alcance on avisos_de_licencia (empresa_id, linea);

create trigger rechazar_borrado before delete on sistemas_conectados
  for each row execute function stc.rechazar_borrado();
create trigger rechazar_truncate before truncate on sistemas_conectados
  for each statement execute function stc.rechazar_borrado();
create trigger empresa_inmutable before update on sistemas_conectados
  for each row execute function stc.empresa_inmutable();

create trigger rechazar_borrado before delete on avisos_de_licencia
  for each row execute function stc.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_de_licencia
  for each statement execute function stc.rechazar_borrado();
create trigger rechazar_cambio before update on avisos_de_licencia
  for each row execute function stc.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita los sistemas conectados; los avisos solo se leen y se agregan.
select plataforma.otorgar_a_app('sistemas_conectados', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('avisos_de_licencia', array['select', 'insert']);
