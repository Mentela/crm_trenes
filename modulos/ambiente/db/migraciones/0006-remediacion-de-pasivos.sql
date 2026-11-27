-- Remediación de los pasivos ambientales a cargo del concesionario (REQ-AMB-008; contrato 19.5.2 a 19.5.4; circular 5,
-- consulta 68): un plan por pasivo detectado con responsable, acciones, fecha comprometida y estado; el cierre con su
-- evidencia (fotos con huella y captura, e informe o análisis si corresponde); y los avisos de la fecha comprometida
-- vencida sin remediar, que deja la tarea programada `ambiente.remediacion-vencida`.
--
-- Multiempresa (contrato 7.2.10.2): el plan y sus avisos llevan `empresa_id`, `linea` y `ramal` (los del pasivo), con
-- índice; la empresa no cambia nunca. Conservación (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y
-- `conservar_hasta`.

create table remediaciones_pasivos (
  id text primary key check (id ~ '^rem_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Los del pasivo detectado: si el pasivo se mueve, el plan lo sigue en la misma transacción.
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Un plan por pasivo detectado. Sin clave foránea: el pasivo detectado no se borra nunca (rechazar_borrado) y una
  -- referencia impediría que su TRUNCATE llegue al trigger que lo rechaza; el caso de uso comprueba que exista.
  pasivo_detectado_id text not null unique check (pasivo_detectado_id ~ '^pdt_[0-9a-f-]{36}$'),
  responsable text not null check (btrim(responsable) <> '' and length(responsable) <= 200),
  acciones text not null check (btrim(acciones) <> '' and length(acciones) <= 4000),
  fecha_comprometida date not null,
  requiere_informe boolean not null default false,
  estado text not null default 'planificada' check (estado in ('planificada', 'en_curso', 'remediada')),
  -- El cierre: solo una remediación «remediada» lo tiene, y siempre completo.
  remediado_el date,
  observaciones_del_cierre text check (observaciones_del_cierre is null or length(observaciones_del_cierre) <= 4000),
  cerrado_por text,
  cerrado_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint remediada_con_cierre check (
    (estado = 'remediada') = (remediado_el is not null)
    and (estado = 'remediada') = (cerrado_por is not null)
    and (estado = 'remediada') = (cerrado_en is not null)
    and (estado = 'remediada' or observaciones_del_cierre is null)
  )
);

create index remediaciones_pasivos_por_alcance on remediaciones_pasivos (empresa_id, linea, ramal);
create index remediaciones_pasivos_abiertas_por_fecha on remediaciones_pasivos (fecha_comprometida)
  where estado <> 'remediada';

-- La evidencia del cierre: fotos (con su captura) e informes o análisis, con su huella en el almacén.
create table evidencias_remediacion (
  id text primary key check (id ~ '^evr_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  remediacion_id text not null references remediaciones_pasivos (id),
  -- El orden en que se cargó en el cierre: primero las fotos, después los documentos.
  orden integer not null check (orden >= 0),
  clase text not null check (clase in ('foto', 'informe', 'analisis')),
  descripcion text check (descripcion is null or length(descripcion) <= 4000),
  clave text not null,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano bigint not null check (tamano > 0),
  -- Solo de una foto: fecha, hora y posición de captura (del EXIF o del dispositivo, nunca de la carga).
  tomada_en timestamptz,
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  origen_fecha text check (origen_fecha in ('archivo', 'dispositivo')),
  origen_posicion text check (origen_posicion in ('archivo', 'dispositivo')),
  conservar_hasta date not null,
  subida_en timestamptz not null default now(),
  constraint foto_con_captura check (
    (clase = 'foto') = (tomada_en is not null)
    and (clase = 'foto') = (lat is not null and lon is not null)
    and (clase = 'foto') = (origen_fecha is not null and origen_posicion is not null)
  )
);

create index evidencias_remediacion_por_empresa on evidencias_remediacion (empresa_id);
create index evidencias_remediacion_por_remediacion on evidencias_remediacion (remediacion_id, orden);

-- Un aviso por plan y fecha comprometida: la tarea es idempotente, y una fecha nueva que también vence avisa otra vez.
create table avisos_remediacion (
  id text primary key check (id ~ '^arm_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null,
  ramal text not null,
  remediacion_id text not null references remediaciones_pasivos (id),
  fecha_comprometida date not null,
  avisado_en timestamptz not null default now(),
  conservar_hasta date not null,
  constraint un_aviso_por_remediacion_y_fecha unique (remediacion_id, fecha_comprometida)
);

create index avisos_remediacion_por_alcance on avisos_remediacion (empresa_id, linea, ramal);

-- Lo remediado no se corrige: solo sigue la ubicación de su pasivo (línea y ramal) y la versión del registro.
create function ambiente.remediacion_cerrada_inmutable() returns trigger
language plpgsql as $$
begin
  if old.estado = 'remediada'
     and (to_jsonb(new) - 'linea' - 'ramal' - 'version' - 'actualizado_en')
         is distinct from (to_jsonb(old) - 'linea' - 'ramal' - 'version' - 'actualizado_en') then
    raise exception 'ambiente.%: un pasivo remediado no cambia', tg_table_name
      using errcode = 'insufficient_privilege',
            hint = 'El cierre con su evidencia es definitivo (contrato 19.5.4)';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on remediaciones_pasivos
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on remediaciones_pasivos
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on remediaciones_pasivos
  for each row execute function ambiente.empresa_inmutable();
create trigger remediacion_cerrada_inmutable before update on remediaciones_pasivos
  for each row execute function ambiente.remediacion_cerrada_inmutable();

create trigger rechazar_borrado before delete on evidencias_remediacion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on evidencias_remediacion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on evidencias_remediacion
  for each row execute function ambiente.rechazar_modificacion();

create trigger rechazar_borrado before delete on avisos_remediacion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_remediacion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on avisos_remediacion
  for each row execute function ambiente.rechazar_modificacion();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita los planes; la evidencia y los avisos solo se leen y se agregan.
select plataforma.otorgar_a_app('remediaciones_pasivos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('evidencias_remediacion', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_remediacion', array['select', 'insert']);
