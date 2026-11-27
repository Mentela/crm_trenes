-- Documentos ambientales con vigencia y vencimiento: versiones del SGAS (REQ-AMB-004; contrato 19.1.1, 19.1.2 y
-- 19.6.1), licencias y permisos ambientales (REQ-AMB-005; contrato 19.1.2, 19.3.2 y 11.4) y legajos ambientales de
-- contratistas, subcontratistas, proveedores y explotadores con sus permisos, seguros y plan de gestión ambiental, y
-- sus asignaciones (REQ-AMB-014; contrato 19.6.6, 21.4 y 10.3). Más los avisos de vencimiento y del reloj del SGAS
-- hasta la TdP que deja la tarea programada.
--
-- Cada documento guarda su archivo de respaldo en el almacén con bloqueo de objetos (`@crm/archivos`): acá quedan su
-- clave, su versión, su huella SHA-256, su tipo y su tamaño, que no cambian nunca. Una versión nueva del SGAS no borra
-- las anteriores; una licencia renovada es otra licencia; un documento renovado del legajo es otro documento.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice. El
-- SGAS es de toda la empresa (sin línea); los documentos de un legajo se autorizan por su legajo.
--
-- Conservación (REQ-AMB-021, contrato 24.3.3): ninguna tabla admite DELETE ni TRUNCATE, cada fila lleva
-- `conservar_hasta` y la empresa de un registro no cambia nunca.

create table versiones_sgas (
  id text primary key check (id ~ '^sga_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  numero integer not null check (numero >= 1),
  vigente_desde date not null,
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  normas_de_referencia text[] not null check (cardinality(normas_de_referencia) between 1 and 30),
  documento_clave text not null,
  documento_version text not null,
  documento_huella text not null check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text not null,
  documento_tamano bigint not null check (documento_tamano > 0),
  -- La presentación con constancia ante la AC la registra T1-78.
  presentada_en timestamptz,
  registrada_por text not null,
  registrada_en timestamptz not null default now(),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  actualizado_en timestamptz not null default now(),
  constraint numero_de_sgas_unico unique (empresa_id, numero)
);

create index versiones_sgas_por_alcance on versiones_sgas (empresa_id, vigente_desde);

create table licencias (
  id text primary key check (id ~ '^lic_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Sin ramal solo el alcance de toda una línea.
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  alcance text not null check (alcance in ('obra', 'instalacion', 'linea', 'ramal')),
  objeto text not null check (btrim(objeto) <> '' and length(objeto) <= 200),
  -- El objeto normalizado (`claveDelObjeto` de dominio/documentos.ts): una licencia renovada es otra con la misma clave.
  objeto_clave text not null check (objeto_clave <> ''),
  autoridad text not null check (btrim(autoridad) <> '' and length(autoridad) <= 200),
  numero text not null check (btrim(numero) <> '' and length(numero) <= 100),
  emitida_el date not null,
  vence_el date not null,
  aviso_dias_antes integer not null check (aviso_dias_antes between 0 and 365),
  documento_clave text not null,
  documento_version text not null,
  documento_huella text not null check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text not null,
  documento_tamano bigint not null check (documento_tamano > 0),
  registrada_por text not null,
  registrada_en timestamptz not null default now(),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  actualizado_en timestamptz not null default now(),
  constraint vence_despues_de_emitida check (vence_el > emitida_el),
  constraint ramal_segun_alcance check ((alcance = 'linea') = (ramal is null))
);

create index licencias_por_alcance on licencias (empresa_id, linea, ramal);
create index licencias_por_vencimiento on licencias (vence_el);
create index licencias_por_objeto on licencias (empresa_id, linea, ramal, alcance, objeto_clave);

create table legajos_ambientales (
  id text primary key check (id ~ '^leg_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Dónde actúa el tercero, si se acota a una línea o a un ramal.
  linea text check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  razon_social text not null check (btrim(razon_social) <> '' and length(razon_social) <= 200),
  cuit text not null check (cuit ~ '^[0-9]{11}$'),
  tipo text not null check (tipo in ('contratista', 'subcontratista', 'proveedor', 'explotador')),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  actualizado_en timestamptz not null default now(),
  constraint ramal_con_linea check (ramal is null or linea is not null),
  -- Un legajo por tercero en cada empresa.
  constraint un_legajo_por_cuit unique (empresa_id, cuit)
);

create index legajos_ambientales_por_alcance on legajos_ambientales (empresa_id, linea, ramal);

create table documentos_legajo (
  id text primary key check (id ~ '^dlg_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  legajo_id text not null references legajos_ambientales (id),
  tipo text not null check (tipo in ('permiso', 'seguro', 'plan_de_gestion_ambiental')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 500),
  emitido_el date,
  vence_el date not null,
  aviso_dias_antes integer not null check (aviso_dias_antes between 0 and 365),
  documento_clave text not null,
  documento_version text not null,
  documento_huella text not null check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text not null,
  documento_tamano bigint not null check (documento_tamano > 0),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint vence_despues_de_emitido check (emitido_el is null or vence_el > emitido_el)
);

create index documentos_legajo_por_legajo on documentos_legajo (legajo_id, tipo, vence_el);
create index documentos_legajo_por_empresa on documentos_legajo (empresa_id);
create index documentos_legajo_por_vencimiento on documentos_legajo (vence_el);

create table asignaciones_legajo (
  id text primary key check (id ~ '^asg_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  legajo_id text not null references legajos_ambientales (id),
  destino text not null check (destino in ('obra', 'actividad', 'inmueble')),
  objeto text not null check (btrim(objeto) <> '' and length(objeto) <= 200),
  linea text check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- La habilitación ambiental del tercero al asignarlo: si no lo estaba, la asignación generó una alerta.
  habilitado boolean not null,
  faltantes text[] not null,
  vencidos text[] not null,
  asignado_por text not null,
  asignado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint ramal_con_linea check (ramal is null or linea is not null)
);

create index asignaciones_legajo_por_legajo on asignaciones_legajo (legajo_id);
create index asignaciones_legajo_por_alcance on asignaciones_legajo (empresa_id, linea, ramal);

create table avisos_vencimiento (
  id text primary key check (id ~ '^avd_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text,
  ramal text,
  clase text not null check (clase in ('licencia', 'documento_legajo')),
  documento_id text not null,
  estado text not null check (estado in ('por_vencer', 'vencido')),
  vence_el date not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  -- Un aviso por estado y documento: la tarea programada es idempotente aunque corra muchas veces.
  constraint un_aviso_por_documento_y_estado unique (documento_id, estado)
);

create index avisos_vencimiento_por_alcance on avisos_vencimiento (empresa_id, linea, ramal);

create table avisos_reloj_sgas (
  id text primary key check (id ~ '^ars_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  estado text not null check (estado in ('por_vencer', 'vencido')),
  vence timestamptz not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_aviso_del_sgas_por_estado unique (empresa_id, estado)
);

-- El archivo de respaldo de un documento no cambia: uno nuevo es otro registro.
create function ambiente.documento_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.documento_clave, new.documento_version, new.documento_huella, new.documento_tipo, new.documento_tamano)
     is distinct from
     (old.documento_clave, old.documento_version, old.documento_huella, old.documento_tipo, old.documento_tamano) then
    raise exception 'ambiente.%: el documento de respaldo no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Un documento renovado se registra como uno nuevo';
  end if;
  return new;
end;
$$;

-- Una versión del SGAS no se corrige: se registra otra. Solo cambia su presentación (una vez) y su versión.
create function ambiente.version_sgas_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.numero, new.vigente_desde, new.responsable, new.normas_de_referencia, new.registrada_por,
      new.registrada_en, new.conservar_hasta)
     is distinct from
     (old.numero, old.vigente_desde, old.responsable, old.normas_de_referencia, old.registrada_por,
      old.registrada_en, old.conservar_hasta)
     or (old.presentada_en is not null and new.presentada_en is distinct from old.presentada_en) then
    raise exception 'ambiente.%: una versión del SGAS no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Un cambio del SGAS se registra como versión nueva (contrato 19.1.2)';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on versiones_sgas
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on versiones_sgas
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on versiones_sgas
  for each row execute function ambiente.empresa_inmutable();
create trigger documento_inmutable before update on versiones_sgas
  for each row execute function ambiente.documento_inmutable();
create trigger version_sgas_inmutable before update on versiones_sgas
  for each row execute function ambiente.version_sgas_inmutable();

create trigger rechazar_borrado before delete on licencias
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on licencias
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on licencias
  for each row execute function ambiente.empresa_inmutable();
create trigger documento_inmutable before update on licencias
  for each row execute function ambiente.documento_inmutable();

create trigger rechazar_borrado before delete on legajos_ambientales
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on legajos_ambientales
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on legajos_ambientales
  for each row execute function ambiente.empresa_inmutable();

-- Los documentos del legajo, las asignaciones y los avisos solo se agregan.
create trigger rechazar_borrado before delete on documentos_legajo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on documentos_legajo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on documentos_legajo
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on asignaciones_legajo
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on asignaciones_legajo
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on asignaciones_legajo
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_vencimiento
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_vencimiento
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_vencimiento
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_reloj_sgas
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_reloj_sgas
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_reloj_sgas
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) registra y edita versiones del SGAS (solo su presentación), licencias y legajos;
-- los documentos del legajo, las asignaciones y los avisos solo se agregan.
select plataforma.otorgar_a_app('versiones_sgas', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('licencias', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('legajos_ambientales', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('documentos_legajo', array['select', 'insert']);
select plataforma.otorgar_a_app('asignaciones_legajo', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_vencimiento', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_reloj_sgas', array['select', 'insert']);
