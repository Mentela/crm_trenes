-- Relevamiento de existencia y estado de los bienes transferidos (REQ-BIE-003; contrato 5.2.1 inc. 1, 6.1.1, 6.1.4 a
-- 6.1.6; PBCG 3.2.2.2) y ocupación de los inmuebles (REQ-BIE-004; contrato 6.1.2; PBCP anexo 2 de cada línea), con
-- los avisos del reloj del informe conjunto (120 días desde la firma del contrato). El cierre del informe conjunto con
-- efecto ante el Concedente es T1-76; la lectura auditada de la identidad de los ocupantes, T1-88.
--
-- Multiempresa (contrato 7.2.10.2): toda tabla lleva `empresa_id`. Un relevamiento cuelga de su bien (clave foránea
-- compuesta con la empresa) y se autoriza por la línea y el ramal actuales del bien; una ocupación lleva además su
-- propia línea y ramal (el de su zona, o el del bien si la zona es un polígono), con índice. Ningún registro se borra.

create table relevamientos (
  id text primary key check (id ~ '^rlv_[0-9a-f-]{36}$'),
  bien_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  -- Contrato 6.1.1: la existencia de cada bien transferido.
  existencia text not null check (existencia in ('verificada', 'faltante', 'no_relevada')),
  -- Contrato 6.1.1 y 6.1.4: el estado físico y jurídico; contrato 6.1.6: los contratos y gravámenes que pesan sobre él.
  estado_fisico text check (estado_fisico is null or (btrim(estado_fisico) <> '' and length(estado_fisico) <= 4000)),
  estado_juridico text check (
    estado_juridico is null or (btrim(estado_juridico) <> '' and length(estado_juridico) <= 4000)
  ),
  contratos_y_gravamenes jsonb not null default '[]'::jsonb check (jsonb_typeof(contratos_y_gravamenes) = 'array'),
  fecha date,
  responsable text check (responsable is null or (btrim(responsable) <> '' and length(responsable) <= 300)),
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null,
  actualizado_por text not null,
  actualizado_en timestamptz not null,
  -- Un solo relevamiento por bien: el informe conjunto tiene una fila por bien transferido.
  unique (bien_id),
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id),
  -- Un bien relevado (verificado o faltante) tiene fecha y responsable; uno verificado, además, sus dos estados.
  constraint relevado_con_fecha_y_responsable check (
    existencia = 'no_relevada' or (fecha is not null and responsable is not null)
  ),
  constraint verificado_con_estados check (
    existencia <> 'verificada' or (estado_fisico is not null and estado_juridico is not null)
  )
);

create index relevamientos_por_empresa on relevamientos (empresa_id, bien_id);
create index relevamientos_por_existencia on relevamientos (empresa_id, existencia);

create table ocupaciones (
  id text primary key check (id ~ '^ocu_[0-9a-f-]{36}$'),
  bien_id text not null,
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  ramal text check (ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  -- Contrato 6.1.2 (i): la zona, como polígono WGS84 (GeoJSON) o como tramo de un ramal entre dos km.
  zona_poligono jsonb check (zona_poligono is null or jsonb_typeof(zona_poligono) = 'object'),
  zona_ramal text check (zona_ramal ~ '^[a-z0-9][a-z0-9-]*$'),
  zona_km_desde numeric(9, 3) check (zona_km_desde >= 0),
  zona_km_hasta numeric(9, 3) check (zona_km_hasta >= 0),
  -- Contrato 6.1.2 (ii): el carácter de la ocupación.
  caracter text not null check (
    caracter in ('usurpacion', 'intrusion', 'ocupacion_con_titulo', 'uso_operador_pasajeros', 'instalacion_municipal',
                 'otra')
  ),
  detalle text check (detalle is null or (btrim(detalle) <> '' and length(detalle) <= 4000)),
  -- Desde cuándo se conoce la ocupación y cuándo se liberó la zona (sin fecha, sigue ocupada).
  desde date,
  liberada_el date,
  version integer not null default 1 check (version >= 1),
  registrada_por text not null,
  registrada_en timestamptz not null,
  actualizada_por text not null,
  actualizada_en timestamptz not null,
  unique (id, empresa_id),
  foreign key (bien_id, empresa_id) references bienes (id, empresa_id),
  -- REQ-BIE-004: una ocupación no se guarda sin zona; el tramo va completo y ordenado; el ramal de la ocupación es el
  -- de su tramo.
  constraint zona_obligatoria check (zona_poligono is not null or zona_ramal is not null),
  constraint tramo_completo check (
    (zona_ramal is null and zona_km_desde is null and zona_km_hasta is null)
    or (zona_ramal is not null and zona_km_desde is not null and zona_km_hasta is not null
        and zona_km_desde <= zona_km_hasta and ramal = zona_ramal)
  ),
  constraint otra_con_detalle check (caracter <> 'otra' or detalle is not null),
  constraint liberada_despues check (liberada_el is null or desde is null or liberada_el >= desde)
);

create index ocupaciones_por_alcance on ocupaciones (empresa_id, linea, ramal);
create index ocupaciones_por_bien on ocupaciones (bien_id);

-- Contrato 6.1.2 (iii): la identidad de los ocupantes, si se conoce. Es un dato personal (Ley 25.326): vive aparte,
-- ninguna ruta de T1-44 la devuelve y la exportación la excluye (T1-56); su lectura auditada es T1-88.
create table ocupantes (
  ocupacion_id text primary key,
  empresa_id text not null,
  identidad text check (identidad is null or (btrim(identidad) <> '' and length(identidad) <= 1000)),
  registrado_por text not null,
  registrado_en timestamptz not null,
  actualizado_por text not null,
  actualizado_en timestamptz not null,
  foreign key (ocupacion_id, empresa_id) references ocupaciones (id, empresa_id)
);

comment on table ocupantes is
  'reservado: identidad de los ocupantes de los inmuebles (contrato 6.1.2 iii; Ley 25.326). Solo la lee T1-88, auditada.';

create index ocupantes_por_empresa on ocupantes (empresa_id);

-- Avisos del reloj del informe conjunto (REQ-BIE-003): uno por empresa, línea y estado (`por_vencer`, `vencido`); la
-- tarea programada es idempotente.
create table avisos_informe_conjunto (
  id text primary key check (id ~ '^aic_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea ~ '^[a-z0-9][a-z0-9-]*$'),
  estado text not null check (estado in ('por_vencer', 'vencido')),
  vence timestamptz not null,
  sin_relevar integer not null check (sin_relevar >= 0),
  registrado_en timestamptz not null,
  constraint un_aviso_por_estado unique (empresa_id, linea, estado)
);

create index avisos_informe_conjunto_por_linea on avisos_informe_conjunto (empresa_id, linea);

-- La empresa y el bien de un relevamiento o de una ocupación no cambian nunca (contrato 7.2.10.2).
create function bienes.duenio_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id or new.bien_id is distinct from old.bien_id
     or new.id is distinct from old.id then
    raise exception 'bienes.%: la empresa, el bien y el id no cambian', tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create function bienes.ocupante_inmutable() returns trigger
language plpgsql as $$
begin
  if new.empresa_id is distinct from old.empresa_id or new.ocupacion_id is distinct from old.ocupacion_id then
    raise exception 'bienes.ocupantes: la empresa y la ocupación no cambian'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create function bienes.aviso_inmutable() returns trigger
language plpgsql as $$
begin
  raise exception 'bienes.avisos_informe_conjunto: un aviso no cambia'
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger rechazar_borrado before delete on relevamientos
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on relevamientos
  for each statement execute function bienes.rechazar_borrado();
create trigger duenio_inmutable before update on relevamientos
  for each row execute function bienes.duenio_inmutable();

create trigger rechazar_borrado before delete on ocupaciones
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on ocupaciones
  for each statement execute function bienes.rechazar_borrado();
create trigger duenio_inmutable before update on ocupaciones
  for each row execute function bienes.duenio_inmutable();

create trigger rechazar_borrado before delete on ocupantes
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on ocupantes
  for each statement execute function bienes.rechazar_borrado();
create trigger ocupante_inmutable before update on ocupantes
  for each row execute function bienes.ocupante_inmutable();

create trigger rechazar_borrado before delete on avisos_informe_conjunto
  for each row execute function bienes.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_informe_conjunto
  for each statement execute function bienes.rechazar_borrado();
create trigger aviso_inmutable before update on avisos_informe_conjunto
  for each row execute function bienes.aviso_inmutable();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita: nunca borra. Los avisos solo se agregan.
select plataforma.otorgar_a_app('relevamientos', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('ocupaciones', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('ocupantes', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('avisos_informe_conjunto', array['select', 'insert']);
