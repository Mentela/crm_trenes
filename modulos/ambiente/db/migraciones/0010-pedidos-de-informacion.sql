-- Pedidos de información adicional de la AC sobre la gestión ambiental y social (REQ-AMB-017; contrato 19.6.8 y 24.1.5;
-- anexo IV 5.5: 1.000 UP por día si no se presenta), con su plazo y los documentos del módulo que arman la respuesta. El
-- envío de la respuesta con hora y constancia es T1-79.
--
-- Multiempresa (contrato 7.2.10.2): cada pedido lleva `empresa_id` y, si se acota, `linea` y `ramal`, con índice; la
-- empresa no cambia nunca. Conservación (REQ-AMB-021, contrato 24.3.3): ni DELETE ni TRUNCATE, y `conservar_hasta`.

create table pedidos_informacion (
  id text primary key check (id ~ '^pin_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  -- Un pedido sobre toda la empresa no lleva línea ni ramal; uno con ramal lleva también su línea.
  linea text check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Cuándo llegó el pedido: desde ahí corre el plazo.
  recibido_en timestamptz not null,
  -- Quién lo pide en la AC (área o funcionario).
  requirente text not null check (btrim(requirente) <> '' and length(requirente) <= 200),
  -- Nota, expediente o acta de la AC.
  referencia text check (referencia is null or (btrim(referencia) <> '' and length(referencia) <= 100)),
  asunto text not null check (btrim(asunto) <> '' and length(asunto) <= 4000),
  -- El plazo que fija la AC y su vencimiento (último instante dentro del plazo), calculado al registrar o editar.
  plazo_cantidad integer not null check (plazo_cantidad between 1 and 365),
  plazo_unidad text not null check (plazo_unidad in ('dias_habiles', 'dias_corridos')),
  vence_en timestamptz not null,
  conservar_hasta date not null,
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint ramal_con_linea check (ramal is null or linea is not null),
  constraint vence_despues_de_recibido check (vence_en > recibido_en)
);

create index pedidos_informacion_por_alcance on pedidos_informacion (empresa_id, linea, ramal);
create index pedidos_informacion_por_vencimiento on pedidos_informacion (empresa_id, vence_en);

-- Los documentos que arman la respuesta: uno subido para el pedido (un mapa, por ejemplo) o uno que ya está en el
-- repositorio del módulo (una foto de la línea de base, el acta o el convenio de un registro social, el permiso de una
-- licencia), con su clave, versión y huella en el almacén. Vinculado al pedido, no cambia ni se borra.
create table documentos_pedido_informacion (
  id text primary key check (id ~ '^dpi_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  pedido_id text not null references pedidos_informacion (id),
  clase text not null check (clase in ('mapa', 'foto', 'convenio', 'permiso', 'acta', 'minuta', 'otro')),
  descripcion text not null check (btrim(descripcion) <> '' and length(descripcion) <= 500),
  origen text not null check (origen in ('subido', 'foto_linea_base', 'registro_social', 'licencia')),
  -- El registro del módulo de donde sale el documento (sin clave foránea: puede ser de varias tablas).
  origen_id text,
  documento_clave text not null,
  documento_version text not null,
  documento_huella text not null check (documento_huella ~ '^[0-9a-f]{64}$'),
  documento_tipo text not null,
  documento_tamano bigint not null check (documento_tamano > 0),
  conservar_hasta date not null,
  vinculado_por text not null,
  vinculado_en timestamptz not null default now(),
  constraint origen_identificado check ((origen = 'subido') = (origen_id is null)),
  constraint un_archivo_por_pedido unique (pedido_id, documento_clave, documento_version)
);

create index documentos_pedido_informacion_por_pedido on documentos_pedido_informacion (pedido_id);
create index documentos_pedido_informacion_por_empresa on documentos_pedido_informacion (empresa_id);

create trigger rechazar_borrado before delete on pedidos_informacion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on pedidos_informacion
  for each statement execute function ambiente.rechazar_borrado();
create trigger empresa_inmutable before update on pedidos_informacion
  for each row execute function ambiente.empresa_inmutable();

create trigger rechazar_borrado before delete on documentos_pedido_informacion
  for each row execute function ambiente.rechazar_borrado();
create trigger rechazar_truncate before truncate on documentos_pedido_informacion
  for each statement execute function ambiente.rechazar_borrado();
create trigger rechazar_modificacion before update on documentos_pedido_informacion
  for each row execute function ambiente.rechazar_modificacion();

-- Datos personales reservados (Ley 25.326): quien reclama y su contacto no salen en la exportación ambiental salvo que
-- se pidan explícitamente (`incluirReservados` de @crm/db, que se audita).
comment on column reclamos_comunidad.reclamante is 'reservado: dato personal de quien reclama (Ley 25.326)';
comment on column reclamos_comunidad.contacto is 'reservado: dato personal de quien reclama (Ley 25.326)';

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita los pedidos; los documentos vinculados solo se leen y se agregan.
select plataforma.otorgar_a_app('pedidos_informacion', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('documentos_pedido_informacion', array['select', 'insert']);
