-- Plan de respuesta ante emergencias (PRE): versiones con su comunicación a la CNRT y su coordinación con cada
-- operador, cambios significativos que piden revisión, simulacros, personal alcanzado, capacitaciones y los avisos de
-- sus relojes (T1-33; REQ-SUC-019 a REQ-SUC-022; contrato 7.6.2; técnico 8.1).
--
-- Multiempresa (contrato 7.2.10.2): cada tabla de negocio lleva `empresa_id` y `linea` (el PRE, el personal y las
-- capacitaciones son de toda la línea, sin ramal) o `linea`, `ramal` y `km` (el simulacro, que ocurre en un lugar),
-- con índice. Las coordinaciones cuelgan de la versión y repiten empresa y línea con una clave foránea compuesta, así
-- la base no deja declarar otras. La empresa de un registro no cambia nunca.
--
-- Conservación (contrato 24.3.3): como el resto del esquema, ninguna tabla admite DELETE ni TRUNCATE y
-- `conservar_hasta` se extiende pero nunca se acorta.

create table versiones_del_pre (
  id text primary key check (id ~ '^pre_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- 1, 2, 3… por empresa y línea: cada revisión es una versión nueva (contrato 7.6.2.3).
  numero integer not null check (numero >= 1),
  titulo text not null check (btrim(titulo) <> '' and length(titulo) <= 400),
  -- Código y revisión del documento del PRE (no confundir con un documento de identidad).
  referencia_documento text not null
    check (btrim(referencia_documento) <> '' and length(referencia_documento) <= 400),
  revisada_el date not null,
  motivo text not null check (btrim(motivo) <> '' and length(motivo) <= 4000),
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  vigente_desde date not null,
  -- Cambios significativos que esta revisión atiende (técnico 8.1.4).
  cambios_atendidos text[] not null default '{}',
  -- Contrato 7.6.2.1: comunicación a la CNRT, con su constancia. Se completa una sola vez.
  comunicada_el date,
  constancia_cnrt text check (length(constancia_cnrt) <= 400),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint numero_unico_por_linea unique (empresa_id, linea, numero),
  constraint id_empresa_linea unique (id, empresa_id, linea),
  constraint rige_despues_de_revisada check (vigente_desde >= revisada_el),
  constraint comunicacion_completa check (
    (comunicada_el is null and constancia_cnrt is null)
    or (comunicada_el is not null and btrim(coalesce(constancia_cnrt, '')) <> '' and comunicada_el >= revisada_el))
);

create index versiones_del_pre_por_alcance on versiones_del_pre (empresa_id, linea);

-- Contrato 7.6.2.2: coordinación del PRE con cada operador, con su constancia. Una por operador y versión.
create table coordinaciones_del_pre (
  id text primary key check (id ~ '^cop_[0-9a-f-]{36}$'),
  version_id text not null,
  empresa_id text not null,
  linea text not null,
  operador text not null check (btrim(operador) <> '' and length(operador) <= 200),
  coordinada_el date not null,
  constancia text not null check (btrim(constancia) <> '' and length(constancia) <= 400),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint de_la_version foreign key (version_id, empresa_id, linea)
    references versiones_del_pre (id, empresa_id, linea),
  constraint una_por_operador unique (version_id, operador)
);

create index coordinaciones_del_pre_por_alcance on coordinaciones_del_pre (empresa_id, linea);
create index coordinaciones_del_pre_por_version on coordinaciones_del_pre (version_id);

-- Técnico 8.1.4: un cambio significativo en la infraestructura o la operación abre una revisión pendiente, que se
-- cierra cuando una versión lo nombra en `cambios_atendidos`.
create table cambios_significativos_del_pre (
  id text primary key check (id ~ '^cpr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('infraestructura', 'operacion')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  ocurrido_el date not null,
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now()
);

create index cambios_significativos_del_pre_por_alcance on cambios_significativos_del_pre (empresa_id, linea);

-- Contrato 7.6.2.4 y técnico 8.1.5: simulacros con los operadores y los organismos públicos.
create table simulacros_del_pre (
  id text primary key check (id ~ '^sim_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  fecha date not null,
  escenario text not null check (btrim(escenario) <> '' and length(escenario) <= 4000),
  -- [{ "tipo": "operador" | "organismo" | "propio", "nombre": … }]
  participantes jsonb not null check (jsonb_typeof(participantes) = 'array' and jsonb_array_length(participantes) > 0),
  resultados text not null check (btrim(resultados) <> '' and length(resultados) <= 8000),
  -- [{ "descripcion", "responsable", "vence", "estado", "evidencia": { "referencia", "huella" } | null }]
  acciones jsonb not null default '[]' check (jsonb_typeof(acciones) = 'array'),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index simulacros_del_pre_por_alcance on simulacros_del_pre (empresa_id, linea, ramal);
create index simulacros_del_pre_por_ubicacion on simulacros_del_pre (ramal, km);
create index simulacros_del_pre_por_fecha on simulacros_del_pre (empresa_id, linea, fecha desc);

-- Técnico 8.1.7 inc. 3: padrón del personal operativo y jerárquico que se capacita en el PRE.
create table personal_del_pre (
  id text primary key check (id ~ '^ppr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  legajo text not null check (btrim(legajo) <> '' and length(legajo) <= 40),
  nombre text not null check (btrim(nombre) <> '' and length(nombre) <= 200),
  categoria text not null check (categoria in ('operativo', 'jerarquico')),
  activo boolean not null default true,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint legajo_unico_por_empresa unique (empresa_id, legajo)
);

comment on table personal_del_pre is
  'reservado: legajos y nombres del personal alcanzado por la capacitación en el PRE (Ley 25.326).';

create index personal_del_pre_por_alcance on personal_del_pre (empresa_id, linea);

create table capacitaciones_del_pre (
  id text primary key check (id ~ '^cap_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  fecha date not null,
  contenido text not null check (btrim(contenido) <> '' and length(contenido) <= 4000),
  instructor text not null check (btrim(instructor) <> '' and length(instructor) <= 200),
  asistentes text[] not null check (cardinality(asistentes) > 0),
  constancia text not null check (btrim(constancia) <> '' and length(constancia) <= 400),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

comment on column capacitaciones_del_pre.asistentes is
  'reservado: legajos de quienes asistieron (Ley 25.326); salen en la exportación del registro para la CNRT.';

create index capacitaciones_del_pre_por_alcance on capacitaciones_del_pre (empresa_id, linea);
create index capacitaciones_del_pre_por_fecha on capacitaciones_del_pre (empresa_id, fecha);
create index capacitaciones_del_pre_por_asistente on capacitaciones_del_pre using gin (asistentes);

-- Avisos de los relojes del PRE que deja la tarea programada: uno por empresa, línea, tipo, estado y referencia (el
-- vencimiento del reloj o el año de la capacitación), así la tarea es idempotente.
create table avisos_del_pre (
  id text primary key check (id ~ '^apr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (tipo in ('revision', 'simulacro', 'capacitacion')),
  estado text not null check (estado in ('por_vencer', 'vencido', 'sin_capacitacion')),
  referencia text not null check (btrim(referencia) <> ''),
  detalle jsonb not null default '{}' check (jsonb_typeof(detalle) = 'object'),
  conservar_hasta date not null,
  registrado_en timestamptz not null default now(),
  constraint un_aviso_por_estado unique (empresa_id, linea, tipo, estado, referencia)
);

create index avisos_del_pre_por_alcance on avisos_del_pre (empresa_id, linea);

-- Una versión del PRE no cambia lo revisado: solo se completa una vez la comunicación a la CNRT (y se extiende la
-- conservación). Corregir es registrar otra versión.
create function sucesos.version_del_pre_inmutable() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - array['comunicada_el', 'constancia_cnrt', 'conservar_hasta', 'version', 'actualizado_en'])
        is distinct from
      (to_jsonb(old) - array['comunicada_el', 'constancia_cnrt', 'conservar_hasta', 'version', 'actualizado_en'])
    or (old.comunicada_el is not null
        and (new.comunicada_el, new.constancia_cnrt) is distinct from (old.comunicada_el, old.constancia_cnrt)) then
    raise exception 'sucesos.%: una versión del PRE no cambia; registrá otra versión', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Contrato 7.6.2.3: cada revisión queda como una versión nueva';
  end if;
  return new;
end;
$$;

do $$
declare
  tabla text;
begin
  foreach tabla in array array['versiones_del_pre', 'coordinaciones_del_pre', 'cambios_significativos_del_pre',
      'simulacros_del_pre', 'personal_del_pre', 'capacitaciones_del_pre', 'avisos_del_pre'] loop
    execute format('create trigger rechazar_borrado before delete on sucesos.%I
      for each row execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger rechazar_truncate before truncate on sucesos.%I
      for each statement execute function sucesos.rechazar_borrado()', tabla);
    execute format('create trigger conservacion_no_se_acorta before update of conservar_hasta on sucesos.%I
      for each row execute function sucesos.conservacion_no_se_acorta()', tabla);
    execute format('create trigger empresa_inmutable before update of empresa_id on sucesos.%I
      for each row execute function sucesos.empresa_inmutable()', tabla);
  end loop;
  -- Constancias, cambios registrados y avisos: no se modifican.
  foreach tabla in array array['coordinaciones_del_pre', 'cambios_significativos_del_pre', 'avisos_del_pre'] loop
    execute format('create trigger rechazar_cambio before update on sucesos.%I
      for each row execute function sucesos.rechazar_cambio()', tabla);
  end loop;
end;
$$;

create trigger version_del_pre_inmutable before update on versiones_del_pre
  for each row execute function sucesos.version_del_pre_inmutable();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita; nunca borra.
select plataforma.otorgar_a_app('versiones_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('coordinaciones_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('cambios_significativos_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('simulacros_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('personal_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('capacitaciones_del_pre', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('avisos_del_pre', array['select', 'insert', 'update']);
