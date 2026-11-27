-- Pasivos ambientales detectados después de la TdP y su clasificación contra la línea de base aprobada (REQ-AMB-006;
-- contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1; circular 5, consulta 68), con el reloj del aviso a la AC del pasivo
-- preexistente no conocido (REQ-AMB-007: 20 días hábiles desde la detección). La comunicación a la AC con constancia
-- es T1-79.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id`, `linea` y `ramal`, con índice; la empresa de un
-- registro no cambia nunca. Conservación (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y `conservar_hasta`.

create table pasivos_detectados (
  id text primary key check (id ~ '^pdt_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text not null check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  km_inicio numeric(9, 3) not null check (km_inicio >= 0),
  km_fin numeric(9, 3) not null check (km_fin >= km_inicio),
  tipo text not null check (tipo in ('basural', 'rezago_de_infraestructura', 'derrame', 'otro')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 4000),
  detectado_en timestamptz not null,
  -- Contrato 19.5.1 a 19.5.3: una de tres, con fundamento; mientras nadie la confirme, sin clasificar.
  clasificacion text check (
    clasificacion in ('incluido_en_linea_de_base', 'preexistente_no_conocido', 'generado_por_obras_o_servicios')
  ),
  fundamento text check (fundamento is null or (btrim(fundamento) <> '' and length(fundamento) <= 4000)),
  -- El pasivo de la línea de base y la versión aprobada con que se vinculó un «incluido en la línea de base».
  pasivo_linea_base_id text references pasivos_linea_base (id),
  version_linea_base_id text references versiones_linea_base (id),
  clasificado_por text,
  clasificado_en timestamptz,
  -- REQ-AMB-007: fin del vigésimo día hábil desde la detección, solo para un «preexistente no conocido».
  aviso_vence_en timestamptz,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint clasificado_con_fundamento check (
    (clasificacion is null) = (fundamento is null)
    and (clasificacion is null) = (clasificado_por is null)
    and (clasificacion is null) = (clasificado_en is null)
  ),
  constraint incluido_con_pasivo_vinculado check (
    (clasificacion is not distinct from 'incluido_en_linea_de_base') = (pasivo_linea_base_id is not null)
    and (pasivo_linea_base_id is null) = (version_linea_base_id is null)
  ),
  constraint reloj_del_preexistente check (
    (clasificacion is not distinct from 'preexistente_no_conocido') = (aviso_vence_en is not null)
  )
);

create index pasivos_detectados_por_alcance on pasivos_detectados (empresa_id, linea, ramal);
create index pasivos_detectados_por_ubicacion on pasivos_detectados (ramal, km_inicio, km_fin);
create index pasivos_detectados_por_aviso on pasivos_detectados (aviso_vence_en) where aviso_vence_en is not null;

create trigger rechazar_borrado before delete on pasivos_detectados
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on pasivos_detectados
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on pasivos_detectados
  for each row execute function ambiente.empresa_inmutable();

select plataforma.otorgar_a_app('pasivos_detectados', array['select', 'insert', 'update']);
