-- Versiones congeladas de la línea de base, acto de la AC y avisos del reloj hasta la TdP (REQ-AMB-003; contrato
-- 19.4.1 a 19.4.3; circular 5, consulta 68; anexo IV 5.5).
--
-- Una versión es la línea de base de una empresa en una línea (todos sus ramales) congelada con su contenido (puntos,
-- pasivos y fotos, en JSON canónico) y la huella SHA-256 de ese contenido. Los puntos y los pasivos siguen editándose:
-- un cambio posterior se congela como versión nueva y la anterior queda como estaba. Lo congelado no cambia nunca (lo
-- rechaza la base); de una versión solo cambian el estado y la presentación. Pasa a «aprobada» u «observada» solo con
-- el acto de la AC, que queda en su propia tabla con fecha y referencia.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y `linea`, con índice. Una versión abarca todos los
-- ramales de la línea, así que no lleva `ramal`: un usuario restringido a un ramal no la ve.
--
-- Conservación (REQ-AMB-021, contrato 24.3.3): ninguna tabla admite DELETE ni TRUNCATE, cada fila lleva
-- `conservar_hasta` y la empresa de un registro no cambia nunca.

create table versiones_linea_base (
  id text primary key check (id ~ '^vlb_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  numero integer not null check (numero >= 1),
  -- SHA-256 del JSON canónico de `contenido` (dominio/versiones.ts).
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  contenido jsonb not null,
  cantidad_de_puntos integer not null check (cantidad_de_puntos >= 0),
  cantidad_de_pasivos integer not null check (cantidad_de_pasivos >= 0),
  cantidad_de_fotos integer not null check (cantidad_de_fotos >= 0),
  estado text not null default 'congelada' check (estado in ('congelada', 'presentada', 'aprobada', 'observada')),
  -- La presentación con constancia ante la AC la registra T1-78.
  presentada_en timestamptz,
  congelada_por text not null,
  congelada_en timestamptz not null default now(),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  actualizado_en timestamptz not null default now(),
  constraint numero_unico_por_linea unique (empresa_id, linea, numero)
);

create index versiones_linea_base_por_alcance on versiones_linea_base (empresa_id, linea);

create table actos_ac_linea_base (
  id text primary key check (id ~ '^aac_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- La AC se expide una vez sobre cada versión.
  version_id text not null unique references versiones_linea_base (id),
  resultado text not null check (resultado in ('aprobada', 'observada')),
  fecha date not null,
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  observaciones text check (observaciones is null or length(observaciones) <= 4000),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  conservar_hasta date not null
);

create index actos_ac_linea_base_por_alcance on actos_ac_linea_base (empresa_id, linea);

create table avisos_reloj_linea_base (
  id text primary key check (id ~ '^arl_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  estado text not null check (estado in ('por_vencer', 'vencido')),
  vence timestamptz not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  -- Un aviso por estado: la tarea programada es idempotente aunque corra muchas veces.
  constraint un_aviso_por_estado unique (empresa_id, linea, estado)
);

-- Lo congelado no cambia: solo el estado (una vez resuelta por la AC, tampoco), la presentación y la versión del
-- registro.
create function ambiente.version_congelada_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.linea, new.numero, new.huella, new.contenido, new.cantidad_de_puntos, new.cantidad_de_pasivos,
      new.cantidad_de_fotos, new.congelada_por, new.congelada_en, new.conservar_hasta)
     is distinct from
     (old.linea, old.numero, old.huella, old.contenido, old.cantidad_de_puntos, old.cantidad_de_pasivos,
      old.cantidad_de_fotos, old.congelada_por, old.congelada_en, old.conservar_hasta) then
    raise exception 'ambiente.%: el contenido de una versión congelada no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Un cambio de la línea de base se congela como versión nueva (contrato 19.4.1)';
  end if;
  if old.estado in ('aprobada', 'observada') and new.estado is distinct from old.estado then
    raise exception 'ambiente.%: la AC ya se expidió sobre esta versión', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Registros que no se corrigen: el acto de la AC y los avisos del reloj.
create function ambiente.rechazar_modificacion() returns trigger
language plpgsql as $$
begin
  raise exception 'ambiente.% no admite %: es un registro inalterable', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger rechazar_borrado before delete on versiones_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on versiones_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on versiones_linea_base
  for each row execute function ambiente.empresa_inmutable();
create trigger version_congelada_inmutable before update on versiones_linea_base
  for each row execute function ambiente.version_congelada_inmutable();

create trigger rechazar_borrado before delete on actos_ac_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on actos_ac_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on actos_ac_linea_base
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_reloj_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_reloj_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_reloj_linea_base
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) congela versiones y les cambia el estado; los actos y los avisos solo se agregan.
select plataforma.otorgar_a_app('versiones_linea_base', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('actos_ac_linea_base', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_reloj_linea_base', array['select', 'insert']);
