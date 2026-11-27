-- Operadores del acceso abierto, sus solicitudes de acceso y los convenios de circulación (REQ-ACC-001 y REQ-ACC-005;
-- contrato 1.1.1.115, 7.2.1.1, 7.2.3.4 y 7.2.5.1; técnico 5.4).
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` (la empresa del usuario que la registró) y
-- `operador_empresa_id` (la empresa del operador), con su `linea`, indexados: el operador ve lo suyo porque la
-- autorización por recurso filtra por `operador_empresa_id` y `linea`. Ninguna de las dos empresas cambia nunca.
--
-- Conservación (contrato 24.3.3): ninguna tabla admite DELETE ni TRUNCATE y cada fila lleva `conservar_hasta`. El
-- historial de la marca de vinculación y los convenios firmados tampoco admiten UPDATE; una solicitud resuelta no
-- vuelve a cambiar.

create table operadores (
  id text primary key check (id ~ '^ope_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null check (operador_empresa_id ~ '^[a-z0-9][a-z0-9-]*$'),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  razon_social text not null check (btrim(razon_social) <> '' and length(razon_social) <= 4000),
  -- Contrato 1.1.1.115 y 7.2.1.1: inscripción en el RNOF con número, fecha y constancia.
  rnof_numero text not null check (btrim(rnof_numero) <> '' and length(rnof_numero) <= 4000),
  rnof_inscripto_el date not null,
  rnof_constancia text not null check (btrim(rnof_constancia) <> '' and length(rnof_constancia) <= 4000),
  rnof_vence_el date check (rnof_vence_el is null or rnof_vence_el > rnof_inscripto_el),
  -- Contrato 7.2.3.4: marca de vinculación vigente (el historial está en `vinculaciones`).
  vinculado boolean not null,
  causa_vinculacion text check (
    causa_vinculacion in ('concesionario', 'controlada', 'controlante', 'mismo_grupo', 'ex_integrante_del_oferente')
  ),
  vinculacion_vigente_desde date not null,
  vinculacion_fundamento text not null check (btrim(vinculacion_fundamento) <> ''),
  -- La concesionaria inscripta como operador: vinculada por ser el concesionario y con un alta de dos usuarios.
  es_la_concesionaria boolean not null,
  alta_confirmada_por text,
  alta_confirmada_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint causa_si_vinculado check (vinculado = (causa_vinculacion is not null)),
  constraint concesionaria_vinculada check (
    not es_la_concesionaria or (vinculado and causa_vinculacion = 'concesionario')
  ),
  constraint confirmacion_completa check ((alta_confirmada_por is null) = (alta_confirmada_en is null)),
  -- Un operador por empresa y línea: la solicitud lo encuentra por los dos.
  constraint un_operador_por_empresa_y_linea unique (operador_empresa_id, linea)
);

create index operadores_por_empresa on operadores (empresa_id);

create table vinculaciones (
  id text primary key check (id ~ '^vin_[0-9a-f-]{36}$'),
  operador_id text not null references operadores (id),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  vinculado boolean not null,
  causa text check (
    causa in ('concesionario', 'controlada', 'controlante', 'mismo_grupo', 'ex_integrante_del_oferente')
  ),
  vigente_desde date not null,
  fundamento text not null check (btrim(fundamento) <> ''),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  constraint causa_si_vinculado check (vinculado = (causa is not null))
);

create index vinculaciones_por_operador on vinculaciones (operador_id, registrado_en);
create index vinculaciones_por_alcance on vinculaciones (operador_empresa_id, linea);
create index vinculaciones_por_empresa on vinculaciones (empresa_id);

create table solicitudes (
  id text primary key check (id ~ '^sol_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null check (operador_empresa_id ~ '^[a-z0-9][a-z0-9-]*$'),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  estado text not null default 'recibida' check (estado in ('recibida', 'aprobada', 'rechazada')),
  recibida_en timestamptz not null default now(),
  resuelta_por text,
  resuelta_en timestamptz,
  -- Técnico 5.4.2.1: aprobar abre el reloj de 60 días corridos para firmar el convenio.
  convenio_vence_en timestamptz,
  motivo_rechazo text check (motivo_rechazo in ('sin-inscripcion-vigente', 'fundado')),
  fundamento_rechazo text,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  actualizado_en timestamptz not null default now(),
  constraint resolucion_completa check (
    (estado = 'recibida' and resuelta_por is null and resuelta_en is null and convenio_vence_en is null
      and motivo_rechazo is null and fundamento_rechazo is null)
    or (estado = 'aprobada' and resuelta_por is not null and resuelta_en is not null and convenio_vence_en is not null
      and motivo_rechazo is null and fundamento_rechazo is null)
    or (estado = 'rechazada' and resuelta_por is not null and resuelta_en is not null and convenio_vence_en is null
      and motivo_rechazo is not null and btrim(coalesce(fundamento_rechazo, '')) <> '')
  )
);

create index solicitudes_por_alcance on solicitudes (operador_empresa_id, linea);
create index solicitudes_por_empresa on solicitudes (empresa_id);

create table convenios (
  id text primary key check (id ~ '^cnv_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  operador_empresa_id text not null,
  linea text not null,
  solicitud_id text not null unique references solicitudes (id),
  operador_id text not null references operadores (id),
  -- Firmado por las dos partes, cada una con su fecha; rige desde la TdP si se firmó en la transición.
  firmado_por_operador_el date not null,
  firmado_por_concesionario_el date not null,
  firmado_el date not null check (firmado_el = greatest(firmado_por_operador_el, firmado_por_concesionario_el)),
  vigente_desde date not null check (vigente_desde >= firmado_el),
  -- Técnico 2.1.1.8 y 5.4.2.3: contenido mínimo del convenio.
  clausula_acceso text not null check (btrim(clausula_acceso) <> ''),
  clausula_seguridad_y_mantenimiento text not null check (btrim(clausula_seguridad_y_mantenimiento) <> ''),
  clausula_peaje text not null check (btrim(clausula_peaje) <> ''),
  clausula_resolucion_de_conflictos text not null check (btrim(clausula_resolucion_de_conflictos) <> ''),
  -- Versión del convenio modelo (REQ-ACC-003), como dato hasta que T1-80 versione el modelo.
  modelo_version text not null check (btrim(modelo_version) <> ''),
  conservar_hasta date not null,
  registrado_por text not null,
  registrado_en timestamptz not null default now()
);

create index convenios_por_alcance on convenios (operador_empresa_id, linea);
create index convenios_por_empresa on convenios (empresa_id);

-- Las empresas de un registro no cambian nunca (contrato 7.2.10.2), aunque el código lo intentara.
create function acceso.empresas_inmutables() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id
     or new.operador_empresa_id is distinct from old.operador_empresa_id
     or new.linea is distinct from old.linea then
    raise exception 'acceso.%: la empresa, la empresa del operador y la línea de un registro no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Una solicitud resuelta (aprobada o rechazada) no vuelve a cambiar.
create function acceso.solicitud_resuelta_inmutable() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'recibida' then
    raise exception 'acceso.solicitudes: la solicitud % ya está %, no cambia', old.id, old.estado
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- El historial de la marca y los convenios firmados son registros cerrados: no admiten UPDATE.
create function acceso.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'acceso.% no admite %: es un registro cerrado', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger rechazar_borrado before delete on operadores
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on operadores
  for each statement execute function acceso.rechazar_borrado();
create trigger empresas_inmutables before update on operadores
  for each row execute function acceso.empresas_inmutables();

create trigger rechazar_borrado before delete on vinculaciones
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on vinculaciones
  for each statement execute function acceso.rechazar_borrado();
create trigger rechazar_cambio before update on vinculaciones
  for each row execute function acceso.rechazar_cambio();

create trigger rechazar_borrado before delete on solicitudes
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on solicitudes
  for each statement execute function acceso.rechazar_borrado();
create trigger empresas_inmutables before update on solicitudes
  for each row execute function acceso.empresas_inmutables();
create trigger solicitud_resuelta_inmutable before update on solicitudes
  for each row execute function acceso.solicitud_resuelta_inmutable();

create trigger rechazar_borrado before delete on convenios
  for each row execute function acceso.rechazar_borrado();
create trigger rechazar_truncate before truncate on convenios
  for each statement execute function acceso.rechazar_borrado();
create trigger rechazar_cambio before update on convenios
  for each row execute function acceso.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita operadores y solicitudes; el historial de la marca y los
-- convenios solo se leen y se agregan.
select plataforma.otorgar_a_app('operadores', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('solicitudes', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('vinculaciones', array['select', 'insert']);
select plataforma.otorgar_a_app('convenios', array['select', 'insert']);
