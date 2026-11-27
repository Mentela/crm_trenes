-- Línea de base ambiental (contrato 19.4.1 a 19.4.3; circular 5, consulta 68): puntos relevados (REQ-AMB-001) y
-- pasivos preexistentes a la TdP (REQ-AMB-002), cada uno con sus fotos. Las fotos viven en el almacén de archivos con
-- bloqueo de objetos (`@crm/archivos`); acá quedan su clave, su versión, su huella SHA-256 y la fecha, hora y posición
-- de captura que salieron del archivo o del dispositivo, nunca de la carga.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y, la de puntos y pasivos, `linea` y `ramal`, con
-- índice; la autorización por recurso filtra por los tres. La ubicación es ramal y km: las coordenadas en POSGAR 07 se
-- derivan de `plataforma/red` a la fecha del relevamiento.
--
-- Conservación (REQ-AMB-021, contrato 24.3.3): ninguna tabla admite DELETE ni TRUNCATE, cada fila lleva
-- `conservar_hasta` y la empresa de un registro no cambia nunca. Las fotos son evidencia: tampoco admiten UPDATE.

create table puntos_linea_base (
  id text primary key check (id ~ '^pto_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) not null check (km >= 0),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  relevado_el date not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index puntos_linea_base_por_alcance on puntos_linea_base (empresa_id, linea, ramal);
create index puntos_linea_base_por_ubicacion on puntos_linea_base (ramal, km);

create table pasivos_linea_base (
  id text primary key check (id ~ '^pas_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_inicio numeric(9, 3) not null check (km_inicio >= 0),
  km_fin numeric(9, 3) not null check (km_fin >= 0),
  -- Contrato 19.4.1; consulta 68: catálogo cerrado, «otro» con descripción obligatoria.
  tipo text not null check (tipo in ('basural', 'rezago_de_infraestructura', 'derrame', 'otro')),
  descripcion text check (descripcion is null or length(descripcion) <= 4000),
  extension_estimada_m numeric(12, 2) not null check (extension_estimada_m > 0),
  relevado_el date not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint otro_con_descripcion check (tipo <> 'otro' or btrim(coalesce(descripcion, '')) <> '')
);

create index pasivos_linea_base_por_alcance on pasivos_linea_base (empresa_id, linea, ramal);
create index pasivos_linea_base_por_ubicacion on pasivos_linea_base (ramal, km_inicio, km_fin);

create table fotos_linea_base (
  id text primary key check (id ~ '^fot_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  punto_id text references puntos_linea_base (id),
  pasivo_id text references pasivos_linea_base (id),
  -- Referencia exacta en el almacén: la clave y la versión identifican el contenido, la huella lo verifica.
  clave text not null unique,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano integer not null check (tamano > 0),
  tomada_en timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  origen_fecha text not null check (origen_fecha in ('archivo', 'dispositivo')),
  origen_posicion text not null check (origen_posicion in ('archivo', 'dispositivo')),
  conservar_hasta date not null,
  subida_en timestamptz not null default now(),
  constraint de_un_punto_o_un_pasivo check ((punto_id is null) <> (pasivo_id is null))
);

create index fotos_linea_base_por_empresa on fotos_linea_base (empresa_id);
create index fotos_linea_base_por_punto on fotos_linea_base (punto_id) where punto_id is not null;
create index fotos_linea_base_por_pasivo on fotos_linea_base (pasivo_id) where pasivo_id is not null;

-- La empresa de un registro no cambia nunca (contrato 7.2.10.2): se rechaza aunque el código lo intentara.
create function ambiente.empresa_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id then
    raise exception 'ambiente.%: la empresa de un registro no cambia', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Las fotos son evidencia: una vez guardadas, no se modifican (REQ-AMB-001).
create function ambiente.rechazar_cambio() returns trigger
language plpgsql as $$
begin
  raise exception 'ambiente.% no admite %: las fotos de la línea de base son evidencia', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger rechazar_borrado before delete on puntos_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on puntos_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on puntos_linea_base
  for each row execute function ambiente.empresa_inmutable();

create trigger rechazar_borrado before delete on pasivos_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on pasivos_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on pasivos_linea_base
  for each row execute function ambiente.empresa_inmutable();

create trigger rechazar_borrado before delete on fotos_linea_base
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on fotos_linea_base
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_cambio before update on fotos_linea_base
  for each row execute function ambiente.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita puntos y pasivos; las fotos solo se leen y se agregan.
select plataforma.otorgar_a_app('puntos_linea_base', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('pasivos_linea_base', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('fotos_linea_base', array['select', 'insert']);
