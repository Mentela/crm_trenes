-- Inspecciones y monitoreo ambiental y social (REQ-AMB-009; contrato 19.3.1 y 19.3.2; técnico 17.1.2, 19.2.4 y
-- 25.4.1.4.1.1), los desvíos que abre un resultado «no conforme» y sus acciones correctivas con verificación de eficacia
-- (REQ-AMB-013; contrato 19.6.3 y 19.6.4), con los avisos de la acción vencida sin implementar que deja la tarea
-- programada `ambiente.accion-correctiva-vencida`.
--
-- Multiempresa (contrato 7.2.10.2): cada registro lleva `empresa_id`, `linea` y `ramal`, con índice; la empresa no
-- cambia nunca. El desvío y sus acciones siguen la ubicación de la inspección que los originó. Conservación
-- (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y `conservar_hasta`.

-- Catálogo versionado de aspectos (REQ-AMB-009): una versión nueva se agrega con una migración, con las filas de todos
-- sus aspectos y la fecha desde la que rige; una inspección usa la versión vigente a su fecha y la guarda.
create table aspectos_inspeccion (
  catalogo_version integer not null check (catalogo_version >= 1),
  codigo text not null check (codigo ~ '^[a-z][a-z_]*$'),
  nombre text not null check (btrim(nombre) <> ''),
  -- El orden en que se muestra.
  orden integer not null check (orden >= 0),
  vigente_desde date not null,
  primary key (catalogo_version, codigo)
);

insert into aspectos_inspeccion (catalogo_version, codigo, nombre, orden, vigente_desde) values
  (1, 'residuos', 'Residuos', 0, '2000-01-01'),
  (1, 'derrames', 'Derrames', 1, '2000-01-01'),
  (1, 'emisiones', 'Emisiones', 2, '2000-01-01'),
  (1, 'ruido', 'Ruido', 3, '2000-01-01'),
  (1, 'agua', 'Agua', 4, '2000-01-01'),
  (1, 'suelo', 'Suelo', 5, '2000-01-01'),
  (1, 'fauna_y_flora', 'Fauna y flora', 6, '2000-01-01'),
  (1, 'comunidad', 'Comunidad', 7, '2000-01-01'),
  (1, 'higiene_y_seguridad', 'Higiene y seguridad', 8, '2000-01-01');

create table inspecciones_ambientales (
  id text primary key check (id ~ '^ins_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  -- Dónde, además del ramal y el km: en la traza, en una obra o en un obrador (técnico 19.2.4), con su nombre.
  sitio text not null check (sitio in ('traza', 'obra', 'obrador')),
  sitio_nombre text check (sitio_nombre is null or (btrim(sitio_nombre) <> '' and length(sitio_nombre) <= 200)),
  realizada_el date not null,
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  ambito text not null check (ambito in ('obra', 'trafico', 'mantenimiento')),
  catalogo_version integer not null,
  aspecto text not null,
  resultado text not null check (resultado in ('conforme', 'no_conforme')),
  observaciones text check (observaciones is null or (btrim(observaciones) <> '' and length(observaciones) <= 4000)),
  -- El legajo ambiental del contratista inspeccionado (REQ-AMB-014). Sin clave foránea, como entre los registros de
  -- distintas tareas del módulo: el legajo no se borra nunca y el caso de uso comprueba que exista y sea de la empresa.
  legajo_id text check (legajo_id ~ '^leg_[0-9a-f-]{36}$'),
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  foreign key (catalogo_version, aspecto) references aspectos_inspeccion (catalogo_version, codigo),
  constraint sitio_con_nombre check ((sitio = 'traza') = (sitio_nombre is null)),
  -- Un «no conforme» dice qué se encontró: es la descripción del desvío que abre.
  constraint no_conforme_con_hallazgo check (resultado = 'conforme' or observaciones is not null)
);

create index inspecciones_ambientales_por_alcance on inspecciones_ambientales (empresa_id, linea, ramal);
create index inspecciones_ambientales_por_ubicacion on inspecciones_ambientales (ramal, km);
create index inspecciones_ambientales_por_legajo on inspecciones_ambientales (legajo_id) where legajo_id is not null;

create table evidencias_inspeccion (
  id text primary key check (id ~ '^evi_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  inspeccion_id text not null references inspecciones_ambientales (id),
  orden integer not null check (orden >= 0),
  descripcion text check (descripcion is null or length(descripcion) <= 4000),
  clave text not null,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano bigint not null check (tamano > 0),
  conservar_hasta date not null,
  subida_en timestamptz not null default now()
);

create index evidencias_inspeccion_por_empresa on evidencias_inspeccion (empresa_id);
create index evidencias_inspeccion_por_inspeccion on evidencias_inspeccion (inspeccion_id, orden);

-- Un desvío por inspección «no conforme» (contrato 19.6.3): su estado sale de sus acciones correctivas.
create table desvios_ambientales (
  id text primary key check (id ~ '^dsv_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  inspeccion_id text not null unique references inspecciones_ambientales (id),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  detectado_el date not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index desvios_ambientales_por_alcance on desvios_ambientales (empresa_id, linea, ramal);

-- Contrato 19.6.4: análisis de causa, responsable, plazo de implementación y verificación de eficacia. La ronda cuenta
-- las implementaciones: una verificación «no eficaz» la reabre y la próxima implementación es la ronda siguiente.
create table acciones_correctivas (
  id text primary key check (id ~ '^acc_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  desvio_id text not null references desvios_ambientales (id),
  analisis_de_causa text not null check (btrim(analisis_de_causa) <> '' and length(analisis_de_causa) <= 4000),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  fecha_implementacion date not null,
  estado text not null default 'abierta' check (estado in ('abierta', 'implementada', 'cerrada')),
  ronda integer not null default 1 check (ronda >= 1),
  -- La implementación de la ronda en curso: solo una acción implementada o cerrada la tiene, y siempre completa.
  implementada_el date,
  implementada_por text,
  implementada_en timestamptz,
  cerrada_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint implementada_completa check (
    (estado = 'abierta') = (implementada_el is null)
    and (implementada_el is null) = (implementada_por is null)
    and (implementada_el is null) = (implementada_en is null)
    and (estado = 'cerrada') = (cerrada_en is not null)
  )
);

create index acciones_correctivas_por_alcance on acciones_correctivas (empresa_id, linea, ramal);
create index acciones_correctivas_por_desvio on acciones_correctivas (desvio_id);
create index acciones_correctivas_abiertas_por_fecha on acciones_correctivas (fecha_implementacion)
  where estado = 'abierta';

create table evidencias_accion_correctiva (
  id text primary key check (id ~ '^eac_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  accion_id text not null references acciones_correctivas (id),
  ronda integer not null check (ronda >= 1),
  orden integer not null check (orden >= 0),
  descripcion text check (descripcion is null or length(descripcion) <= 4000),
  clave text not null,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano bigint not null check (tamano > 0),
  conservar_hasta date not null,
  subida_en timestamptz not null default now()
);

create index evidencias_accion_correctiva_por_empresa on evidencias_accion_correctiva (empresa_id);
create index evidencias_accion_correctiva_por_accion on evidencias_accion_correctiva (accion_id, ronda, orden);

-- Una verificación por ronda, con fecha, autor y resultado.
create table verificaciones_eficacia (
  id text primary key check (id ~ '^vef_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  accion_id text not null references acciones_correctivas (id),
  ronda integer not null check (ronda >= 1),
  verificada_el date not null,
  verificada_por text not null,
  resultado text not null check (resultado in ('eficaz', 'no_eficaz')),
  observaciones text check (observaciones is null or length(observaciones) <= 4000),
  conservar_hasta date not null,
  registrada_en timestamptz not null default now(),
  constraint una_verificacion_por_ronda unique (accion_id, ronda)
);

create index verificaciones_eficacia_por_empresa on verificaciones_eficacia (empresa_id);

-- Un aviso por acción y fecha de implementación: la tarea es idempotente, y una fecha nueva que también vence avisa
-- otra vez.
create table avisos_accion_correctiva (
  id text primary key check (id ~ '^aac_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null,
  ramal text not null,
  accion_id text not null references acciones_correctivas (id),
  fecha_implementacion date not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_aviso_por_accion_y_fecha unique (accion_id, fecha_implementacion)
);

create index avisos_accion_correctiva_por_alcance on avisos_accion_correctiva (empresa_id, linea, ramal);

-- Lo que la inspección constató no se corrige: ni el resultado, ni el aspecto, ni la fecha, ni lo que se encontró.
create function ambiente.inspeccion_constatada_inmutable() returns trigger
language plpgsql as $$
begin
  if (new.resultado, new.catalogo_version, new.aspecto, new.realizada_el, new.observaciones)
     is distinct from (old.resultado, old.catalogo_version, old.aspecto, old.realizada_el, old.observaciones) then
    raise exception 'ambiente.%: lo constatado en una inspección no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Una constatación distinta es otra inspección (REQ-AMB-009)';
  end if;
  return new;
end;
$$;

-- El desvío solo sigue la ubicación de su inspección.
create function ambiente.desvio_inmutable() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - 'linea' - 'ramal' - 'version' - 'actualizado_en')
     is distinct from (to_jsonb(old) - 'linea' - 'ramal' - 'version' - 'actualizado_en') then
    raise exception 'ambiente.%: un desvío solo cambia de ubicación con su inspección', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Contrato 19.6.4: no hay «implementada» sin evidencia de esa ronda ni «cerrada» sin una verificación eficaz de esa
-- ronda; lo cerrado no cambia (solo sigue la ubicación de su desvío).
create function ambiente.accion_correctiva_con_respaldo() returns trigger
language plpgsql as $$
begin
  if old.estado = 'cerrada'
     and (to_jsonb(new) - 'linea' - 'ramal' - 'version' - 'actualizado_en')
         is distinct from (to_jsonb(old) - 'linea' - 'ramal' - 'version' - 'actualizado_en') then
    raise exception 'ambiente.%: una acción correctiva cerrada no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'Cerrada con su verificación de eficacia (contrato 19.6.4)';
  end if;
  if new.estado = 'implementada' and not exists (
       select 1 from ambiente.evidencias_accion_correctiva e where e.accion_id = new.id and e.ronda = new.ronda) then
    raise exception 'ambiente.%: no pasa a «implementada» sin evidencia', tg_table_name
      using errcode = 'check_violation';
  end if;
  if new.estado = 'cerrada' and not exists (
       select 1 from ambiente.verificaciones_eficacia v
        where v.accion_id = new.id and v.ronda = new.ronda and v.resultado = 'eficaz') then
    raise exception 'ambiente.%: no pasa a «cerrada» sin una verificación de eficacia', tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on aspectos_inspeccion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on aspectos_inspeccion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on aspectos_inspeccion
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on inspecciones_ambientales
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on inspecciones_ambientales
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on inspecciones_ambientales
  for each row execute function ambiente.empresa_inmutable();
create trigger inspeccion_constatada_inmutable before update on inspecciones_ambientales
  for each row execute function ambiente.inspeccion_constatada_inmutable();

create trigger rechazar_borrado before delete on desvios_ambientales
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on desvios_ambientales
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on desvios_ambientales
  for each row execute function ambiente.empresa_inmutable();
create trigger desvio_inmutable before update on desvios_ambientales
  for each row execute function ambiente.desvio_inmutable();

create trigger rechazar_borrado before delete on acciones_correctivas
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on acciones_correctivas
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on acciones_correctivas
  for each row execute function ambiente.empresa_inmutable();
create trigger accion_correctiva_con_respaldo before insert or update on acciones_correctivas
  for each row execute function ambiente.accion_correctiva_con_respaldo();

create trigger rechazar_borrado before delete on evidencias_inspeccion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on evidencias_inspeccion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on evidencias_inspeccion
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on evidencias_accion_correctiva
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on evidencias_accion_correctiva
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on evidencias_accion_correctiva
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on verificaciones_eficacia
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on verificaciones_eficacia
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on verificaciones_eficacia
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_accion_correctiva
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_accion_correctiva
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_accion_correctiva
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) lee el catálogo; lee, agrega y edita inspecciones, desvíos y acciones; la evidencia,
-- las verificaciones y los avisos solo se leen y se agregan.
select plataforma.otorgar_a_app('aspectos_inspeccion', array['select']);
select plataforma.otorgar_a_app('inspecciones_ambientales', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('evidencias_inspeccion', array['select', 'insert']);
select plataforma.otorgar_a_app('desvios_ambientales', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('acciones_correctivas', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('evidencias_accion_correctiva', array['select', 'insert']);
select plataforma.otorgar_a_app('verificaciones_eficacia', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_accion_correctiva', array['select', 'insert']);
