-- Maestro de bienes concesionados (REQ-BIE-001; contrato 1.1.1.20, 1.1.1.21, 1.1.1.73 y 1.1.1.78; PBCG 3.2.2.1) y su
-- alcance territorial (REQ-BIE-008; circular 5, consulta 62; contrato 6.2.1).
--
-- `bienes` es la identidad de cada bien, con su empresa y su ubicación actual para autorizar y filtrar; el contenido
-- vive en `versiones_bien`: cada cambio cierra la versión vigente (`vigente_hasta`) y agrega la siguiente con su autor
-- y su fecha. Así el inventario se reconstruye tal como estaba en cualquier instante pasado: las versiones con
-- `vigente_desde <= t < vigente_hasta` (o sin `vigente_hasta`).
--
-- Multiempresa (contrato 7.2.10.2): las dos tablas llevan `empresa_id`, `linea` y `ramal` (sin ramal en los bienes que
-- van por línea o por coordenadas), con índice; la autorización por recurso filtra por los tres. La ubicación es ramal
-- y km, como en toda la red; un inmueble puede ir por coordenadas (anexo 2 del PBCP) y un vehículo o una máquina vial,
-- por línea (anexo 3).
--
-- REQ-BIE-001 no pide una fecha de conservación propia: ningún registro se borra (0001-inalterabilidad.sql) y el
-- inventario revierte al Estado con la concesión.

create table bienes (
  id text primary key check (id ~ '^bie_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Número de la versión vigente: el control de edición concurrente (409) y la cantidad de versiones.
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null,
  actualizado_en timestamptz not null,
  -- Para que cada versión repita la empresa de su bien (clave foránea compuesta).
  unique (id, empresa_id)
);

create index bienes_por_alcance on bienes (empresa_id, linea, ramal);

create table versiones_bien (
  bien_id text not null,
  numero integer not null check (numero >= 1),
  empresa_id text not null,
  -- Contrato 1.1.1.20: las cinco clases de bienes concesionados.
  clase text not null check (clase in ('transferido', 'instrumental', 'material', 'incorporado', 'resultante_de_obra')),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  tipo text not null check (
    tipo in ('via', 'obra_de_arte', 'estacion', 'instalacion', 'instrumental', 'material', 'otro', 'inmueble',
             'vehiculo', 'maquina_vial')
  ),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km numeric(9, 3) check (km >= 0),
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  -- Acto del Concedente que afecta a la concesión un bien fuera del anexo I (contrato 6.2.1).
  acto_afectacion_referencia text check (
    acto_afectacion_referencia is null
    or (btrim(acto_afectacion_referencia) <> '' and length(acto_afectacion_referencia) <= 500)
  ),
  acto_afectacion_fecha date,
  -- El tramo del anexo I que contenía el km al registrar la versión (`ConsultasDeRed`); `null` si no hay km o si quedó
  -- fuera y entró por el acto de afectación.
  tramo_id text,
  autor text not null,
  vigente_desde timestamptz not null,
  vigente_hasta timestamptz,
  primary key (bien_id, numero),
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id),
  constraint ramal_con_km check ((ramal is null) = (km is null)),
  constraint coordenadas_completas check ((lat is null) = (lon is null)),
  constraint acto_completo check ((acto_afectacion_referencia is null) = (acto_afectacion_fecha is null)),
  -- REQ-BIE-001: vehículos y máquinas por línea; un inmueble por ramal y km o por coordenadas; el resto, por ramal y km.
  -- `coalesce(…, false)`: un CHECK nulo pasa.
  constraint ubicacion_segun_tipo check (coalesce(
    case
      when tipo in ('vehiculo', 'maquina_vial') then ramal is null and lat is null
      when tipo = 'inmueble' then ramal is not null or lat is not null
      else ramal is not null and lat is null
    end, false)),
  constraint vigencia_ordenada check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

-- Una sola versión vigente por bien.
create unique index versiones_bien_una_vigente on versiones_bien (bien_id) where vigente_hasta is null;
create index versiones_bien_por_alcance on versiones_bien (empresa_id, linea, ramal);
create index versiones_bien_por_ubicacion on versiones_bien (ramal, km) where ramal is not null;
create index versiones_bien_por_vigencia on versiones_bien (vigente_desde, vigente_hasta);

-- La empresa de un bien no cambia nunca (contrato 7.2.10.2): se rechaza aunque el código lo intentara.
create function bienes.empresa_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id or new.id is distinct from old.id then
    raise exception 'bienes.%: la empresa y el id de un bien no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Una versión es historia (REQ-BIE-001): lo único que se le hace es cerrarla, una vez, al crear la siguiente.
create function bienes.version_inmutable() returns trigger
language plpgsql as $$
declare
  comparada bienes.versiones_bien;
begin
  if old.vigente_hasta is not null then
    raise exception 'bienes.versiones_bien: la versión % del bien % ya está cerrada', old.numero, old.bien_id
      using errcode = 'insufficient_privilege';
  end if;
  comparada := new;
  comparada.vigente_hasta := null;
  if comparada is distinct from old then
    raise exception 'bienes.versiones_bien: una versión no cambia; un cambio es una versión nueva'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger rechazar_borrado before delete on bienes
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on bienes
  for each statement execute function bienes.rechazar_borrado();
create trigger empresa_inmutable before update on bienes
  for each row execute function bienes.empresa_inmutable();

create trigger rechazar_borrado before delete on versiones_bien
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on versiones_bien
  for each statement execute function bienes.rechazar_borrado();
create trigger version_inmutable before update on versiones_bien
  for each row execute function bienes.version_inmutable();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita: nunca borra.
select plataforma.otorgar_a_app('bienes', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('versiones_bien', array['select', 'insert', 'update']);
